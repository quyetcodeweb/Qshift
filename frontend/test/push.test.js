import test from "node:test";
import { probeDevice, needsRenewal } from "../src/utils/devicePush.js";
import { shouldRing, pulse, loopTrack, tracks, selectedTrack, trackKey } from "../src/utils/shiftAlarm.js";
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

test("only a visible focused window gets the reminder, and only the matching employee rings", async () => {
  const received = [];
  const tab = { visibilityState: "visible", focused: true, postMessage: msg => received.push(msg) };
  const worker = serviceWorker([{ visibilityState: "hidden" }, { visibilityState: "visible", focused: false }, tab]);
  const payload = { title: "Qshift", body: "Ca sắp tới", tag: "soon:2:345", userId: 5, path: "/" };
  await worker.fire("push", { data: { json: () => payload } });
  assert.equal(worker.displayed[0].requireInteraction, true);
  assert.equal(received.length, 1);
  assert.ok(shouldRing(received[0], 5));
  assert.ok(!shouldRing(received[0], 6));
  for (const tag of ["updates:5", "test:55", "out:1:2", "in:1:2"]) {
    assert.ok(!shouldRing({ ...received[0], tag }, 5));
  }
  tab.visibilityState = "hidden";
  const hidden = serviceWorker([tab]);
  await hidden.fire("push", { data: { json: () => payload } });
  assert.equal(hidden.displayed.length, 1);
  assert.equal(received.length, 1);
});

test("push probe distinguishes HTTP acceptance from a matching receipt or an unrelated message", async () => {
  const worker = new EventTarget();
  function receipt(probe) {
    worker.dispatchEvent(new MessageEvent("message", { data: { type: "qshift-push", tag: "test:" + probe } }));
  }
  assert.equal(await probeDevice(worker, receipt, 10), true);
  assert.equal(await probeDevice(worker, () => receipt("old"), 5), false);
  await assert.rejects(probeDevice(worker, () => Promise.reject(new Error("Unavailable"))), /Unavailable/);
});

test("expired subscriptions and a changed application key require re-registration", () => {
  assert.ok(needsRenewal({ expirationTime: Date.now() - 1 }, "AQID"));
  const sub = { options: { applicationServerKey: Uint8Array.of(1, 2, 3).buffer } };
  assert.ok(!needsRenewal(sub, "AQID"));
  assert.ok(needsRenewal(sub, "AQIE"));
  assert.ok(!needsRenewal(null, "AQID"));
});

test("the alarm pulse is bounded and can be silenced immediately", () => {
  const calls = [];
  const tone = { frequency: {}, connect() {}, start() {}, stop: t => calls.push(t), disconnect: () => calls.push("off") };
  const gain = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
  const stop = pulse({ currentTime: 2, createOscillator: () => tone, createGain: () => ({
    gain, connect() {}, disconnect: () => calls.push("muted"),
  }) });
  stop();
  assert.deepEqual(calls, [2.7, "off", "muted"]);
});

test("each user keeps a valid alarm track and playback loops at original volume until stopped", t => {
  const previous = globalThis.localStorage;
  t.after(() => { if (previous) globalThis.localStorage = previous; else delete globalThis.localStorage; });
  globalThis.localStorage = { getItem: key => key === trackKey(1) ? tracks[2].id : "removed" };
  assert.equal(tracks.length,3);
  assert.equal(selectedTrack(1),tracks[2]);
  assert.equal(selectedTrack(2),tracks[0]);
  const calls = [];
  const source = { connect: node => calls.push(node), start: () => calls.push("play"),
    stop: () => calls.push("stop"), disconnect: () => calls.push("off") };
  const stop = loopTrack({ createBufferSource: () => source, destination: "speaker" }, "audio");
  assert.equal(source.buffer, "audio");
  assert.equal(source.loop, true);
  stop();
  assert.deepEqual(calls,["speaker","play","stop","off"]);
});
