import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";

test("Vercel can start and log in even when QQ documents are absent", async t => {
  process.env.DATABASE_URL = "postgresql://localhost/qshift_test";
  process.env.JWT_SECRET = randomUUID();
  const { default: db } = await import("../src/config/db.js");
  const password = randomUUID();
  const hash = await bcrypt.hash(password, 4);
  t.mock.method(db, "query", async () => ({
    rows: [{ user_id: 1, username: "test", role: "ADMIN", status: true, password: hash }],
  }));

  const read = fs.readFileSync;
  const attempted = [];
  const mock = t.mock.method(fs, "readFileSync", (path, ...args) => {
    if (!String(path).endsWith(".md")) return read(path, ...args);
    attempted.push(String(path));
    throw Object.assign(new Error("Missing document"), { code: "ENOENT", path: String(path) });
  });
  t.mock.method(console, "warn", () => {});
  syncBuiltinESMExports();
  t.after(() => {
    mock.mock.restore();
    syncBuiltinESMExports();
  });

  const { default: handler } = await import("../src/vercel.js");
  const server = createServer(handler).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  const login = body => fetch(base + "/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal((await fetch(base + "/health")).status, 200);
  assert.equal((await login({})).status, 400);
  assert.equal(attempted.length, 0);
  assert.equal((await fetch(base + "/ai/employee-chat", { method: "POST" })).status, 401);
  assert.ok(attempted.some(file => file.endsWith("qshift-guide.md")));
  const response = await login({ username: "test", password });
  assert.equal(response.status, 200);
  assert.ok((await response.json()).token);
});
