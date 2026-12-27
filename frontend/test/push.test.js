import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function serviceWorker(tabs = []) {
  const handlers = {};
  const displayed = [];
  const opened = [];
  const self = {
    location: { origin: "https://qshift.vercel.app" },
    registration: { showNotification: async (title, options) => displayed.push({ title, ...options }) },
    addEventListener(name, callback) { handlers[name] = callback; },
  };
  const clients = { matchAll: async () => tabs, openWindow: async url => opened.push(url) };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), { self, clients, URL });
  return {
    displayed, opened,
    async fire(name, event) {
      let pending;
      handlers[name]({ ...event, waitUntil: promise => { pending = promise; } });
      await pending;
    },
  };
}

test("availability push opens the requested period even when Qshift is closed", async () => {
  const { displayed, opened, fire } = serviceWorker();
  const path = "/availabilityPage?month=1&year=2027";
  const payload = { title: "Nhắc nhập lịch rảnh", body: "Tháng 1/2027", path, tag: "updates:2" };
  await fire("push", { data: { json: () => payload } });
  const item = displayed[0];
  assert.equal(item.title, "Qshift · Nhắc nhập lịch rảnh");
  assert.equal(item.body, payload.body);
  assert.equal(item.tag, payload.tag);
  await fire("notificationclick", { notification: { ...item, close() {} } });
  assert.deepEqual(opened, [path]);
});

test("notification clicks reuse a window and only accept known Qshift routes", async () => {
  const visited = [];
  const { fire } = serviceWorker([{ url: "https://qshift.vercel.app/", focus() {}, navigate: url => visited.push(url) }]);
  const paths = ["/market", "/attendance", "/payroll", "/notifications", "/shifts?date=2027-02-01", "/shifts?swap=1"];
  for (const data of [...paths, "https://other.invalid/", "//other.invalid", "/availabilityPage?month=13&year=2027", "/shifts?date=2027-01-01&extra=1"]) {
    await fire("notificationclick", { notification: { data, close() {} } });
  }
  assert.deepEqual(visited, [...paths, "/", "/", "/", "/"]);
});
