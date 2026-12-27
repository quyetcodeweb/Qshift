export function applicationKey(key) {
  const encoded = key.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
}

export function needsRenewal(sub, key) {
  if (!sub) return false;
  if (sub.expirationTime && sub.expirationTime <= Date.now()) return true;
  const existing = sub.options?.applicationServerKey;
  if (!existing || !key) return false;
  const bytes = new Uint8Array(existing);
  const expected = applicationKey(key);
  return bytes.length !== expected.length || !bytes.every((byte, i) => byte === expected[i]);
}

// The acknowledgement can race the HTTP response. Listen before requesting a push.
export async function probeDevice(worker, send, timeout = 8000) {
  const probe = String(Date.now());
  let received;
  let timer;
  const result = new Promise(resolve => { received = resolve; });
  const check = ({ data }) => {
    if (data?.type === "qshift-push" && data.tag === "test:" + probe) received(true);
  };
  worker.addEventListener("message", check);
  try {
    await send(probe);
    timer = setTimeout(() => received(false), timeout);
    return await result;
  } finally {
    clearTimeout(timer);
    worker.removeEventListener("message", check);
  }
}
