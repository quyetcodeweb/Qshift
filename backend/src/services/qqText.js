// Keep the literal readFileSync(new URL(...)) at each call site for Vercel's file tracer.
export function optionalQQText(read, fallback = "") {
  try {
    return read();
  } catch (error) {
    if (!["ENOENT", "EACCES", "ENOTDIR"].includes(error.code)) throw error;
    console.warn("[qq.knowledge] Could not load document", error.code, error.path);
    return fallback;
  }
}
