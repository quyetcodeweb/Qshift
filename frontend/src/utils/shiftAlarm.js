export const alarmKey = userId => "qshift.shift-alarm." + userId;

export function enabledAlarm(userId) {
  try { return localStorage.getItem(alarmKey(userId)) === "yes"; }
  catch { return false; }
}

export function shouldRing(message, userId) {
  return message?.type === "qshift-push" && message.userId === userId &&
    typeof message.tag === "string" && message.tag.startsWith("soon:");
}

// Short pulses of a single tone, with a soft attack/release to avoid clicks.
export function pulse(context) {
  const tone = context.createOscillator();
  const volume = context.createGain();
  const at = context.currentTime;
  tone.frequency.value = 820;
  tone.connect(volume);
  volume.connect(context.destination);
  volume.gain.setValueAtTime(0, at);
  for (const offset of [0, 0.36]) {
    volume.gain.setValueAtTime(0, at + offset);
    volume.gain.linearRampToValueAtTime(0.09, at + offset + 0.025);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + offset + 0.3);
  }
  tone.start(at);
  tone.stop(at + 0.7);
  return () => { tone.disconnect(); volume.disconnect(); };
}

export const tracks = [
  { id: "sunrise", name: "Bình minh", style: "Piano và chuông trong trẻo" },
  { id: "island", name: "Nắng biển", style: "Giai điệu vui tươi" },
  { id: "spark", name: "Bật dậy", style: "Nhịp nhanh, mạnh mẽ" },
];
export const trackKey = id => alarmKey(id) + ".track";
export function selectedTrack(userId) {
  try {
    const value = localStorage.getItem(trackKey(userId));
    return tracks.find(track => track.id === value) || tracks[0];
  } catch { return tracks[0]; }
}

export function loopTrack(context, buffer) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(context.destination);
  source.start();
  return () => { source.stop(); source.disconnect(); };
}
