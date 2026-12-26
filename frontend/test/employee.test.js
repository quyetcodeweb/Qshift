import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { completeWeeks, weekPattern, repeatWeek, suggestedWeek } from "../src/utils/availabilityWeek.js";
import { agenda, localClock } from "../src/utils/personalSchedule.js";

function grid(days) {
  return Object.fromEntries(Array.from({ length: days }, (_, i) => [i + 1, { 1: false, 2: false }]));
}
test("complete week needs every weekday including explicit days off", () => {
  const month = grid(31);
  for (let i=2; i<=8; i++) month[i][1] = i !== 6;
  assert.deepEqual(completeWeeks(month, []), []);
  assert.deepEqual(completeWeeks(month, [6]), [2]);
  const pattern = weekPattern(month, 2, 12, 2026);
  const { next, changed } = repeatWeek(month, pattern, 12, 2026);
  assert.ok(changed.includes("1"));
  assert.equal(next[13][1], false);
  assert.equal(next[31][1], true);
  assert.equal(month[31][1], false);
  const leap = repeatWeek(grid(29), pattern, 2, 2028);
  assert.equal(leap.next[29][1], true);
  assert.equal(leap.next[6][1], false);
  assert.equal(repeatWeek(grid(31), pattern, 12, 2027).next[5][1], false);
});
test("QQ suggests only a unique shift and keeps explicitly busy dates free", () => {
  const shifts = [{shift_id:1,shift_name:"Sáng"},{shift_id:2,shift_name:"Ca tối"}];
  const rule = { time:"toi", weekend:true, except:[6] };
  const { next } = suggestedWeek(grid(31), shifts, rule, 12, 2026);
  assert.deepEqual(next[1], {1:false,2:true});
  assert.deepEqual(next[5], {1:true,2:true});
  assert.deepEqual(next[6], {1:false,2:false});
  assert.equal(suggestedWeek(grid(31), [...shifts,shifts[1]], rule, 12, 2026),null);
});
test("home uses Vietnam time and handles consecutive and overnight attendance", () => {
  const shifts = [
    { schedule_id:1,work_date:"2026-12-31",start_time:"18:00",end_time:"22:00" },
    { schedule_id:2,work_date:"2026-12-31",start_time:"22:00",end_time:"06:00" },
  ];
  const state = iso => agenda(shifts,localClock(Date.parse(iso)));
  assert.equal(state("2026-12-31T10:44Z").action,"");
  assert.equal(state("2026-12-31T10:45Z").action,"check_in");
  shifts[0].check_in = "2026-12-31 18:00";
  shifts[1].check_in = shifts[0].check_in;
  assert.equal(state("2026-12-31T23:00Z").active.schedule_id,2);
  assert.equal(state("2026-12-31T15:00Z").action,"");
  assert.equal(state("2026-12-31T23:00Z").action,"check_out");
  assert.equal(state("2027-01-01T03:00Z").active,undefined);
});
test("worker serves cached offline shell only on failed navigation, never on API calls", async () => {
  const listeners = {};
  const script = readFileSync(new URL("../public/sw.js",import.meta.url),"utf8");
  const self = { location:{origin:"https://app.example"}, addEventListener(k,fn){listeners[k]=fn;} };
  runInNewContext(script,{self,URL,caches:{match:async key=>key},fetch:async()=>{throw new Error("offline");}});
  const request = { method:"GET",mode:"navigate",url:"https://app.example/shifts" };
  let response;
  const respondWith = value => {response=value;};
  listeners.fetch({request,respondWith});
  assert.equal(await response,"/offline.html");
  response = null;
  request.url="https://app.example/api/personal/today";
  listeners.fetch({request,respondWith});
  assert.equal(response,null);
  request.method="POST";
  request.url="https://app.example/";
  listeners.fetch({request,respondWith});
  assert.equal(response,null);
});
