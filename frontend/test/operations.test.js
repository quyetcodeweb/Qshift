import test from "node:test";
import assert from "node:assert/strict";
import { attendanceSummary, staffing, reviewReason } from "../src/utils/operations.js";

test("staffing counts only available workers without published shifts", () => {
  const staff = ["INACTIVE", "Đang làm việc", "Thử việc", "Nghỉ phép", "ACTIVE"]
    .map((status, employee_id) => ({ employee_id, status }));
  assert.deepEqual(staffing(staff, [{ employee_id: "1" }]), {
    active: 3, inactive: 2, unassigned: [staff[2], staff[4]],
  });
});

test("future schedules are not missing attendance", () => {
  const result = attendanceSummary([{ is_started: false }]);
  assert.equal(result.upcoming, 1);
  assert.equal(result.completionRate, "—");
  assert.equal(result.attendanceRate, "—");
  assert.equal(result.issues.length, 0);
});

test("only ended shifts enter completion and only paired timestamps enter hours", () => {
  const base = { is_started: true, is_ended: true, scheduled_hours: 8, work_date: "2026-10-12" };
  const report = attendanceSummary([
    { ...base, effective_check_in: "2026-10-12 08:00", is_ended: false, needs_resolution: true, late_minutes: 4, employee_id: 29 },
    { ...base, effective_check_in: "2026-10-02 08:00", effective_check_out: "2026-10-02 15:00", actual_hours: 7, early_leave_minutes: 60 },
    { ...base, needs_resolution: true },
    { ...base, payroll_status: "RESOLVED_NO_PAY" },
  ]);
  assert.equal(report.completionRate, "33%");
  assert.equal(report.attendanceRate, "50%");
  assert.equal(report.scheduled, 8);
  assert.equal(report.actual, 7);
  assert.equal(report.early, 1);
  assert.equal(report.lateByEmployee.get(29), 1);
  assert.deepEqual(report.byDay.map(day => day.label), ["02", "12"]);
  assert.deepEqual(report.issues.map(reviewReason), ["Đi trễ", "Thiếu giờ vào"]);
});
