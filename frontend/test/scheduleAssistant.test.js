import test from "node:test";
import assert from "node:assert/strict";
import { applyInput, assistantSummary } from "../src/utils/scheduleAssistant.js";
import { emptyPlan } from "../src/utils/shiftPlan.js";
import { makeTemplate, restoreTemplate } from "../src/utils/roleAllocation.js";

const shifts = [{ shift_id: 1, shift_name: "Sáng" }, { shift_id: 2, shift_name: "Tối" }];
const rules = { 7: { role_name: "Thu ngân", mode: "required", required_count: 1 } };
const blank = { staffing: emptyPlan, plan: emptyPlan };

test("assistant uses the requested period with weekly rules and daily exceptions", () => {
  const shared = applyInput(blank, "", [{ shift_id: 1, count: 2, rules }]);
  const weekly = applyInput(shared, "6", [{ shift_id: 1, count: 4, rules: {} }]);
  const next = applyInput(weekly, "2028-02-29", [{ shift_id: 1, count: 0, rules: {} }]);
  const result = assistantSummary(next, shifts, "2028-02");
  assert.equal(result.days, 28);
  assert.equal(result.demand["2028-02-05"][1], 4);
  assert.equal(result.demand["2028-02-29"][1], 0);
  assert.equal(result.total, 64);
  assert.deepEqual(result.rows[1].rules, rules);
  assert.deepEqual(blank.staffing.base, {});
});

test("a template can go straight to review and over-allocation prevents generation", () => {
  const config = applyInput(blank, "", [{ shift_id: 1, count: 3, rules }]);
  const { demand } = assistantSummary(blank, shifts, "2027-01");
  const loaded = restoreTemplate(makeTemplate(config.plan, false, config.staffing), demand, shifts,
    [{ role_id: 7, role_name: "Thu ngân" }]);
  assert.equal(assistantSummary(loaded, shifts, "2027-01").total, 93);
  const invalid = applyInput(loaded, "2027-01-15", [{ shift_id: 1, count: 1,
    rules: { 7: { ...rules[7], required_count: 2 } } }]);
  assert.match(assistantSummary(invalid, shifts, "2027-01").warning, /15\/01/);
  assert.equal(loaded.staffing.base[1], 3);
});

test("editing a staffing plan keeps the chosen reserve count outside primary demand", () => {
  const config = applyInput({ ...blank, reserveCount: 2 }, "", [{ shift_id:1, count:1, rules:{} }]);
  assert.equal(config.reserveCount,2);
  assert.equal(assistantSummary(config, shifts, "2028-02").total,29);
});
