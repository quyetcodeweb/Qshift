import test from "node:test";
import assert from "node:assert/strict";
import { agenda, durationLabel, localClock, scheduleWeek } from "../src/utils/personalSchedule.js";

const morning = {
  schedule_id: 1, work_date: "2026-12-31", shift_name: "Sáng",
  start_time: "08:00", end_time: "12:00", role_name: "Thu ngân",
};
const afternoon = {
  ...morning, schedule_id: 2, shift_name: "Chiều", role_name: "Phục vụ",
  start_time: "12:00", end_time: "16:30",
};

test("seven dates roll over the year at Vietnam midnight and count each published shift once", () => {
  const shifts = [
    { ...morning, work_date: "2026-12-30" }, morning, afternoon,
    { ...morning, work_date: "2027-01-06", start_time: "22:00", end_time: "06:00" },
    { ...morning, work_date: "2027-01-07" },
  ];
  const clock = localClock(Date.parse("2026-12-30T17:00Z"));
  const { days, count, duration } = scheduleWeek(shifts, clock);
  assert.equal(days.length, 7);
  assert.equal(days[0].date, "2026-12-31");
  assert.equal(days[6].date, "2027-01-06");
  assert.deepEqual(days[0].rows, [morning, afternoon]);
  assert.equal(days[1].rows.length, 0);
  assert.equal(count, 3);
  assert.equal(durationLabel(duration), "16 giờ 30 phút");
  assert.equal(scheduleWeek(shifts, clock - 1).days[0].date, "2026-12-30");
});

test("the attendance card groups consecutive roles and uses the planned interval for progress", () => {
  const clock = time => Date.parse("2026-12-31T" + time + "Z");
  const shifts = [morning, afternoon];
  const early = agenda(shifts, clock("06:30"));
  assert.equal(early.message, "Còn 1 giờ 30 phút đến giờ làm");
  assert.equal(early.action, "");
  assert.equal(early.opensAt, "07:45");
  assert.equal(early.active.role_name, "Thu ngân / Phục vụ");
  assert.equal(early.next.length, 0);
  assert.equal(agenda(shifts, clock("07:45")).action, "check_in");
  const started = shifts.map(row => ({ ...row, check_in: "2026-12-31 07:50" }));
  assert.equal(agenda(started, clock("07:50")).progress, 0);
  assert.equal(agenda(started, clock("12:15")).progress, 0.5);
  assert.equal(agenda(started, clock("16:30")).action, "check_out");
  assert.equal(agenda(shifts, clock("16:30")).missed.length, 1);
  const done = started.map(row => ({ ...row, check_out: "2026-12-31 16:30" }));
  assert.equal(agenda(done, clock("16:31")).action, "");
  assert.equal(agenda(done, clock("16:31")).message, "Vào lúc 07:50 · Ra lúc 16:30");
  assert.equal(morning.role_name, "Thu ngân");
});

test("a day off can preview the next date without enabling attendance", () => {
  const clock = Date.parse("2026-12-30T20:00Z");
  const off = agenda([morning], clock);
  assert.equal(off.active, undefined);
  assert.equal(off.action, "");
  assert.equal(off.next[0].schedule_id, morning.schedule_id);
  assert.deepEqual(agenda([], clock).next, []);
  assert.equal(durationLabel(scheduleWeek([], clock).duration), "0 phút");
});
