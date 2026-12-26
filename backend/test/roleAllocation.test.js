import { test } from "node:test";
import assert from "node:assert/strict";
import { isTemplatePlan, RoleAllocationError } from "../src/services/roleAllocation.js";

// Exercise the actual scheduling passes against deterministic in-memory query results.
process.env.DATABASE_URL = "postgresql://localhost/qshift_test";
const { default: pool } = await import("../src/config/db.js");
const { generateSchedule } = await import("../src/services/schedule.service.js");
const date = "2026-12-14";
const shifts = [1, 2].map((shift_id) => ({
  shift_id, shift_name: `Ca ${shift_id}`, start_time: "08:00:00", end_time: "12:00:00",
}));
const required = { mode: "required", required_count: 1 };
const preferred = { mode: "preferred", required_count: 1 };

test("weekly roles take precedence over defaults and yield to an explicit date", async (t) => {
  const run = setup(t, { 1: [20] });
  const base = { 1: { 10: required } };
  const options = { weekday_role_requirements: { 1: { 1: { 20: required } } } };
  const monday = await run({ 1: 1 }, base, options);
  assert.equal(monday.generated_shifts[0].role_id, 20);
  const free = await run({ 1: 1 }, base, {
    ...options, daily_role_requirements: { [date]: { 1: {} } },
  });
  assert.equal(free.generated_shifts[0].role_id, null);
  const closed = await run({ 1: 1 }, base, {
    weekday_role_requirements: { 7: { 1: { 20: required } } },
  });
  assert.equal(closed.stats.role_unfulfilled, 1);
});

test("schedule templates accept counts alone and enforce ISO weekdays and integer counts", () => {
  const staffing = { base: { 1: 3 }, weekdays: { 6: { 1: 5 }, 7: { 1: 0 } }, days: {} };
  const template = { base: {}, weekdays: {}, days: {}, staffing };
  assert.equal(isTemplatePlan(template), true);
  assert.equal(isTemplatePlan({ ...template, weekdays: { 0: {} } }), false);
  assert.equal(isTemplatePlan({ ...template, staffing: { ...staffing, weekdays: { 8: {} } } }), false);
  assert.equal(isTemplatePlan({ ...template, staffing: { ...staffing, base: { 1: 2.5 } } }), false);
  assert.equal(isTemplatePlan({ ...template, staffing: { ...staffing, days: { "01": { 1: -1 } } } }), false);
});

function setup(t, staff, registered = Object.keys(staff), existing = [], day = date) {
  t.mock.method(pool, "query", async (sql) => {
    if (sql.includes("FROM schedules")) return { rows: existing };
    if (sql.includes("FROM shifts")) return { rows: shifts };
    if (sql.includes("FROM employee_availability")) {
      return { rows: registered.flatMap((employee_id) =>
        shifts.map(({ shift_id }) => ({ employee_id, shift_id, work_date: day }))) };
    }
    if (sql.includes("FROM employees e") && !sql.includes("COUNT(")) {
      return { rows: Object.entries(staff).map(([employee_id, roles]) => ({ employee_id, status: "ACTIVE", roles })) };
    }
    return { rows: [] };
  });
  return (demand, role_requirements, extra = {}) => generateSchedule({
    month: 12, year: 2026, shifts, role_requirements,
    detailed_requirements: { [date]: demand }, ...extra,
  });
}

test("mandatory shortages stay vacant and preferred gaps accept general staff", async (t) => {
  const run = setup(t, { 1: [10], 2: [], 3: [], 4: [] }, [2, 3, 4]);
  const result = await run({ 1: 3 }, { 1: { 10: required, 20: preferred } }, {
    scheduling_settings: { allow_role_fallback: true },
  });
  assert.deepEqual(result.generated_shifts.map((row) => row.role_id), [null, null]);
  assert.equal(result.stats.unfulfilled, 1);
  assert.equal(result.stats.role_unfulfilled, 1);
  assert.equal(result.assignment_details[date + "_1"].assigned, 2);
});

test("preferences take qualified candidates first, then substitutes without false role labels", async (t) => {
  const run = setup(t, { 1: [], 2: [20] });
  const result = await run({ 1: 2 }, { 1: { 20: { ...preferred, required_count: 2 } } });
  assert.deepEqual(result.generated_shifts.map((row) => [row.employee_id, row.role_id]), [[2, 20], [1, null]]);
  assert.equal(result.stats.role_unfulfilled, 0);
  assert.equal(result.stats.unfulfilled, 0);
});

test("a multi-role employee can change position without counting twice", async (t) => {
  const run = setup(t, { 1: [10, 20], 2: [10] });
  const result = await run({ 1: 2 }, { 1: { 10: required, 20: preferred } });
  assert.deepEqual(result.generated_shifts.map((row) => [row.employee_id, row.role_id]), [[1, 20], [2, 10]]);
  assert.equal(result.employee_generated_counts[1], 1);
  assert.equal(result.stats.role_unfulfilled, 0);
});

test("mandatory roles take precedence over an overlapping preferred shift", async (t) => {
  const run = setup(t, { 1: [10] });
  const result = await run({ 1: 1, 2: 1 }, { 1: { 10: preferred }, 2: { 10: required } });
  assert.deepEqual(result.generated_shifts.map((row) => row.shift_id), [2]);
  assert.equal(result.stats.unfulfilled, 1);
  assert.equal(result.stats.role_unfulfilled, 0);
});

test("excessive allocations fail for the specific day instead of being truncated", async (t) => {
  const run = setup(t, { 1: [10] });
  await assert.rejects(run({}, { 1: { 10: required, 20: preferred } }, {
    detailed_requirements: { [date]: { 1: 2 }, "2026-12-15": { 1: 1 } },
  }), { name: "Error", message: /Ca 1.*15\/12\/2026/ });
  await assert.rejects(run({ 1: 1 }, { 1: { 10: { ...required, mode: "other" } } }), RoleAllocationError);
});

test("unrestricted days still use general staff and report any unfilled positions", async (t) => {
  const run = setup(t, { 1: [] });
  const result = await run({ 1: 2, 2: 0 }, { 2: { 10: required } });
  assert.equal(result.generated_shifts.length, 1);
  assert.equal(result.stats.unfulfilled, 1);
  assert.equal(result.stats.role_unfulfilled, 0);
});

test("daily roles replace defaults, including an explicit unrestricted day", async (t) => {
  const run = setup(t, { 1: [20] });
  const base = { 1: { 10: required } };
  const result = await run({ 1: 1 }, base, {
    daily_role_requirements: { [date]: { 1: { 20: { ...required, role_name: "A" } } } },
  });
  assert.equal(result.generated_shifts[0].role_name, "A");
  const free = await run({ 1: 1 }, base, { daily_role_requirements: { [date]: { 1: {} } } });
  assert.equal(free.generated_shifts[0].role_id, null);
  const normal = await run({ 1: 1 }, base, { daily_role_requirements: { "2026-12-15": { 1: {} } } });
  assert.equal(normal.stats.role_unfulfilled, 1);
  await assert.rejects(run({ 1: 1 }, base, {
    daily_role_requirements: { [date]: { 1: { 20: { ...preferred, required_count: 2 } } } },
  }), RoleAllocationError);
});

test("loading staff roles takes one query even with 100 employees", async (t) => {
  const staff = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 1, [1]]));
  const run = setup(t, staff);
  await run({ 1: 3 }, {});
  const queries = pool.query.mock.calls.map(call => call.arguments[0]);
  assert.equal(queries.filter(sql => sql.includes("employee_role_assignments")).length, 1);
  assert.equal(queries.filter(sql => sql.includes("FROM schedules")).length, 1);
});

test("weekly limits cross New Year while the monthly load resets", async (t) => {
  const day = "2031-01-01";
  const run = setup(t, { 1: [] }, [1], [
    { employee_id: 1, ...shifts[0], work_date: "2030-12-31" },
  ], day);
  const period = { month: 1, year: 2031, detailed_requirements: { [day]: { 1: 1 } } };
  const weekly = await run({}, {}, { ...period, constraints: { max_shifts_per_week: 1 } });
  const monthly = await run({}, {}, { ...period, constraints: { max_shifts_per_month: 1 } });
  assert.equal(weekly.stats.unfulfilled, 1);
  assert.equal(monthly.stats.unfulfilled, 0);
});

test("an empty roster reports unfilled positions", async (t) => {
  const run = setup(t, {});
  const result = await run({ 1: 2 }, {});
  assert.equal(result.stats.unfulfilled, 2);
});
