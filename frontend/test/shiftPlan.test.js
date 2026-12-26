import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyPlan, incrementDemand, inheritedLabel, monthDemand, recurringConfig, setValue,
} from "../src/utils/shiftPlan.js";
import {
  copyRules, describeAllocations, makeTemplate, registrationWarnings, restoreTemplate, rulesFor,
} from "../src/utils/roleAllocation.js";

const shifts = [{ shift_id: 1, shift_name: "Sáng" }, { shift_id: 2, shift_name: "Chiều" }];
const roles = [{ role_id: 10, role_name: "Thu ngân" }];
const cashier = (count) => ({ 10: { role_name: "Thu ngân", mode: "required", required_count: count } });
const staffing = {
  base: { 1: 3 }, weekdays: { 6: { 1: 5 }, 7: { 1: 6 } }, days: { "2026-12-05": { 1: 8 } },
};
const plan = {
  base: { 1: cashier(1) }, weekdays: { 6: { 1: cashier(2) }, 7: { 1: cashier(3) } },
  days: { "2026-12-05": { 1: cashier(4) } },
};

test("December weekends follow the actual year and leap months use the real calendar", () => {
  const dec = monthDemand(staffing, shifts, 2026, 12);
  assert.equal(dec["2026-12-05"][1], 8);
  assert.equal(dec["2026-12-06"][1], 6);
  assert.equal(dec["2026-12-12"][1], 5);
  assert.equal(dec["2026-12-14"][1], 3);
  const next = monthDemand(staffing, shifts, 2027, 12);
  assert.equal(next["2027-12-04"][1], 5);
  assert.equal(next["2027-12-05"][1], 6);
  assert.equal(next["2027-12-06"][1], 3);
  assert.equal(Object.keys(monthDemand(staffing, shifts, 2028, 2)).length, 29);
  assert.equal(Object.keys(monthDemand(staffing, shifts, 2027, 2)).length, 28);
});

test("date, weekday and shared rules inherit independently for counts and roles", () => {
  const date = "2026-12-05";
  assert.deepEqual(rulesFor(plan, 1, date), cashier(4));
  assert.equal(inheritedLabel(plan, 1, date), "Thứ 7");
  const free = setValue(plan, 1, date, {});
  assert.deepEqual(rulesFor(free, 1, date), {});
  const reset = setValue(free, 1, date, null);
  assert.deepEqual(rulesFor(reset, 1, date), cashier(2));
  assert.deepEqual(rulesFor(setValue(reset, 1, "6", null), 1, date), cashier(1));
  const closed = setValue(staffing, 1, date, 0);
  assert.equal(monthDemand(closed, shifts, 2026, 12)[date][1], 0);
  assert.equal(monthDemand(setValue(closed, 1, date, null), shifts, 2026, 12)[date][1], 5);
  assert.equal(monthDemand(setValue(staffing, 1, "6", 9), shifts, 2026, 12)[date][1], 8);
});

test("schedule templates stay reusable across months without mutating saved data", () => {
  const template = makeTemplate(plan, false, staffing);
  assert.deepEqual(template.days, {});
  assert.deepEqual(template.staffing.days, {});
  const demand = monthDemand(emptyPlan, shifts, 2027, 12);
  const loaded = restoreTemplate(template, demand, shifts, roles);
  const next = setValue(loaded.staffing, 1, "2027-12-04", 9);
  assert.equal(monthDemand(next, shifts, 2027, 12)["2027-12-04"][1], 9);
  assert.equal(monthDemand(loaded.staffing, shifts, 2027, 12)["2027-12-04"][1], 5);
  assert.deepEqual(rulesFor(loaded.plan, 1, "2027-12-05"), cashier(3));
  assert.deepEqual(recurringConfig({ plan, staffing }), { plan: loaded.plan, staffing: loaded.staffing });
  const withDays = restoreTemplate(makeTemplate(plan, true, staffing), demand, shifts, roles);
  assert.equal(withDays.staffing.days["2027-12-05"][1], 8);
  assert.deepEqual(rulesFor(withDays.plan, 1, "2027-12-05"), cashier(4));
  assert.equal(makeTemplate(plan).staffing, undefined);
});

test("weekend overrides drive validation and registration warnings; explicit dates win", () => {
  const demand = { "2026-12-05": { 1: 4 }, "2026-12-12": { 1: 1 } };
  const summaries = describeAllocations(shifts, demand, plan.base, plan.days, plan.weekdays);
  assert.deepEqual(summaries[0].invalid.map((entry) => entry.date), ["2026-12-12"]);
  const issues = registrationWarnings(summaries, plan, {}, {});
  assert.match(issues[0].message, /Thu ngân 0\/4/);
  assert.match(issues[1].message, /Thu ngân 0\/2/);
});

test("copy and increment preserve the three levels", () => {
  const copied = copyRules(plan, 1, 2, "", true);
  assert.deepEqual(copied.weekdays[6][2], cashier(2));
  assert.deepEqual(copied.days["2026-12-05"][2], cashier(4));
  const incremented = incrementDemand(staffing, shifts);
  assert.equal(incremented.base[1], 4);
  assert.equal(incremented.weekdays[6][1], 6);
  assert.equal(incremented.days["2026-12-05"][1], 9);
  assert.equal(incremented.days["2026-12-05"][2], undefined);
});
