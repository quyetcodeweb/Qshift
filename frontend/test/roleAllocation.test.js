import test from "node:test";
import assert from "node:assert/strict";
import {
  copyRules, describeAllocations, getMandatoryGaps, makeTemplate, registrationWarnings,
  restoreTemplate, rulesFor, setRules,
} from "../src/utils/roleAllocation.js";

const shifts = [{ shift_id: 1, shift_name: "Sáng" }, { shift_id: 2, shift_name: "Tối" }];
const demand = {
  "2026-12-01": { 1: 5 },
  "2026-12-02": { 1: 3 },
  "2026-12-03": { 1: 0, 2: 0 },
};

test("capacity follows active days and includes both types of positions", () => {
  const allocations = {
    1: { 10: { mode: "required", required_count: 1 }, 20: { mode: "preferred", required_count: 2 } },
    2: { 10: { mode: "required", required_count: 1 } },
  };
  const [morning, evening] = describeAllocations(shifts, demand, allocations);
  assert.deepEqual([morning.min, morning.max, morning.total], [3, 5, 3]);
  assert.equal(morning.warning, "");
  assert.equal(evening.warning, "");
  assert.equal(evening.max, 0);
  allocations[1][10].required_count++;
  const warning = describeAllocations(shifts, demand, allocations)[0].warning;
  assert.match(warning, /Sáng.*02\/12/);
  assert.doesNotMatch(warning, /01\/12|03\/12/);
});

test("changing demand after applying roles revalidates the allocation", () => {
  const allocations = { 1: { 10: { required_count: 2 } } };
  assert.equal(describeAllocations(shifts, demand, allocations)[0].warning, "");
  const reduced = { ...demand, "2026-12-01": { 1: 1 } };
  assert.ok(describeAllocations(shifts, reduced, allocations)[0].warning);
});

test("manual edits update required gaps, substitutions never create phantom vacancies", () => {
  const roles = [
    { mode: "required", role_id: 10, required: 1 },
    { mode: "preferred", role_id: 20, required: 2 },
  ];
  const rows = [{ role_id: null }, { role_id: 20 }];
  const gaps = getMandatoryGaps(roles, rows);
  assert.deepEqual(gaps.map(({ role_id, shortfall }) => [role_id, shortfall]), [[10, 1]]);
  rows.push({ role_id: "10" });
  assert.deepEqual(getMandatoryGaps(roles, rows), []);
});

const first = "2026-12-01";
const second = "2026-12-02";
const cashier = { role_name: "Thu ngân", required_count: 1, mode: "required" };
const barista = { role_name: "Pha chế", required_count: 1, mode: "preferred" };
const base = { 1: { 10: cashier, 20: barista } };
const source = { base, days: { [first]: { 1: {} }, [second]: { 2: { 20: barista } } } };

test("an explicit empty day and a reset to the default are different", () => {
  assert.deepEqual(rulesFor(source, 1, first), {});
  const reset = setRules(source, 1, first, null);
  assert.deepEqual(rulesFor(reset, 1, first), base[1]);
  assert.equal(reset.days[first], undefined);
  assert.deepEqual(rulesFor(source, 1, first), {});
  const limited = { [first]: { 1: 1 }, [second]: { 1: 2 } };
  assert.equal(describeAllocations(shifts, limited, base, source.days)[0].warning, "");
  assert.ok(describeAllocations(shifts, limited, base, reset.days)[0].warning);
});

test("copying a shift can preserve exceptions, replace them, or change just one day", () => {
  const common = copyRules(source, 1, 2, "", false);
  assert.deepEqual(common.base[2], base[1]);
  assert.deepEqual(common.days, source.days);
  const all = copyRules(source, 1, 2, "", true);
  assert.deepEqual(all.days[first][2], {});
  assert.deepEqual(rulesFor(all, 2, second), base[1]);
  const single = copyRules(source, 1, 2, second, true);
  assert.deepEqual(single.days[second][2], base[1]);
  assert.equal(single.base[2], undefined);
  assert.equal(single.days[first][2], undefined);
});

test("templates remap days and names and report missing dates and removed roles", () => {
  const plan = setRules(source, 1, "2026-12-31", { 10: cashier });
  const template = makeTemplate(plan, true);
  assert.deepEqual(makeTemplate(plan, false).days, {});
  const target = { "2027-02-01": {}, "2027-02-02": {} };
  const restored = restoreTemplate(template, target, shifts, [{ role_id: 10, role_name: "Thu tiền" }]);
  assert.deepEqual(restored.plan.days["2027-02-01"][1], {});
  assert.equal(restored.plan.days["2027-02-31"], undefined);
  assert.equal(restored.plan.base[1][10].role_name, "Thu tiền");
  assert.equal(restored.plan.base[1][20], undefined);
  assert.deepEqual(restored.skipped.sort(), ["Pha chế", "ngày 31"]);
});

test("coverage only counts registered employees once for the correct date and shift", () => {
  const config = { [first]: { 1: 2 }, [second]: { 1: 2 } };
  const summaries = describeAllocations(shifts, config, base, source.days);
  const registrations = { 1: { [first]: [1], [second]: ["1"] }, 2: { [first]: [2], [second]: [1] } };
  const roles = { 1: [{ role_id: 10 }, { role_id: 20 }], 2: [] };
  const warnings = registrationWarnings(summaries, source, registrations, roles);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0].message, /^1\/2 người đăng ký$/);
  assert.match(warnings[1].message, /Pha chế 0\/1/);
  assert.doesNotMatch(warnings[1].message, /Thu ngân/);
  roles[2].push({ role_id: "10" });
  assert.deepEqual(registrationWarnings(summaries, source, registrations, roles).map((w) => w.date), [first]);
});
