const required = ["DATABASE_URL", "JWT_SECRET"];
const missing = required.filter(name => !process.env[name]?.trim());

if (missing.length) {
  console.error("Missing Vercel environment variables:", missing.join(", "));
}

export default async function handler(req, res) {
  if (missing.length) {
    res.writeHead(503, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({
      code: "SERVICE_NOT_CONFIGURED",
      message: "Máy chủ chưa được cấu hình đầy đủ. Vui lòng liên hệ quản trị viên.",
    }));
    return;
  }

  const { default: app } = await import("./app.js");
  return app(req, res);
}
