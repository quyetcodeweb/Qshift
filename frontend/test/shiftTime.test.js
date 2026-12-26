import test from "node:test";
import assert from "node:assert/strict";
import { shiftBounds, scheduledTimes, intersects, isCalendarDate } from "../../shared/shiftTime.mjs";

const night = { work_date: "2026-12-31", start_time: "22:00:00", end_time: "06:00:00" };
test("payroll defaults use the following calendar date even at year end", () => {
  assert.deepEqual(scheduledTimes(night), {
    override_check_in: "2026-12-31T22:00", override_check_out: "2027-01-01T06:00",
  });
  assert.equal(scheduledTimes({ ...night, start_time: "01:00" }).override_check_out, "2026-12-31T06:00");
  assert.equal(scheduledTimes({ ...night, work_date: "2028-02-28" }).override_check_out, "2028-02-29T06:00");
  assert.equal(isCalendarDate("2026-02-29"), false);
});
test("conflicts use real start and end dates and allow touching shifts", () => {
  const early = { work_date: "2027-01-01", start_time: "05:59", end_time: "10:00" };
  assert.ok(intersects(shiftBounds(night), shiftBounds(early)));
  assert.ok(!intersects(shiftBounds(night), shiftBounds({ ...early, start_time: "06:00" })));
});
