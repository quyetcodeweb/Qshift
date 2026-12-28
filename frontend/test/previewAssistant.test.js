import test from "node:test";
import assert from "node:assert/strict";
import { applyPreview, previewRequest } from "../src/utils/previewAssistant.js";

const row = { employee_id: 1, shift_id: 2, role_id: null, work_date: "2026-12-20" };
const schedule = {
  month: 12, year: 2026, generated_shifts: [{ ...row, employee_name: "A" }],
  assignment_details: { "2026-12-20_2": { required: 2, assigned: 0, role_requirements: [] } },
};

test("send only the current assignments and requirements, omitting cached counts", () => {
  const body = previewRequest(schedule, "Thêm Hiền", 3, true);
  assert.deepEqual(body.generated_shifts, [row]);
  assert.deepEqual(body.assignment_details["2026-12-20_2"], { required: 2, role_requirements: [] });
  assert.equal(body.employeeId, 3);
  assert.equal(body.allowUnregistered, true);
});

test("apply a reviewed subset once and reject results predating manual edits", () => {
  const chosen = [{ ...row, employee_id: 3 }];
  const next = applyPreview(schedule, schedule, chosen);
  assert.equal(next.generated_shifts.length, 2);
  assert.equal(schedule.generated_shifts.length, 1);
  assert.equal(next.generated_shifts[0], schedule.generated_shifts[0]);
  assert.equal(applyPreview(next, schedule, chosen), next);
  assert.equal(applyPreview(schedule, schedule, []), schedule);
});

test("QQ receives reserve flags for conflict detection and shift counts", () => {
  const body = previewRequest({ ...schedule, generated_shifts: [{ ...row, is_reserve: true }] }, "Số ca");
  assert.equal(body.generated_shifts[0].is_reserve, true);
});

test("only the selected indexes are removed from the original preview", () => {
  const snapshot = { ...schedule, generated_shifts: [row, { ...row, is_reserve:true }, { ...row, employee_id:2 }] };
  const edited = applyPreview(snapshot, snapshot, [{ index:1 }], true);
  assert.deepEqual(edited.generated_shifts,[row,snapshot.generated_shifts[2]]);
  assert.equal(applyPreview(edited, snapshot, [{ index:0 }], true), edited);
  assert.equal(snapshot.generated_shifts.length,3);
});
