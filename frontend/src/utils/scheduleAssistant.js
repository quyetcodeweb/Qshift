import { describeAllocations, rulesFor, totalRoles } from "./roleAllocation.js";
import { monthDemand, resolvedValue, setValue } from "./shiftPlan.js";

export function applyInput(config, scope, entries) {
  let { staffing, plan } = config;
  for (const { shift_id: id, count, rules } of entries) {
    staffing = setValue(staffing, id, scope, count);
    if (Object.keys(rules).length) plan = setValue(plan, id, scope, rules);
  }
  return { ...config, staffing, plan };
}

export function assistantSummary(config, shifts, period) {
  const [year, month] = period.split("-").map(Number);
  const { staffing, plan } = config;
  const demand = monthDemand(staffing, shifts, year, month);
  const summaries = describeAllocations(shifts, demand, plan.base, plan.days, plan.weekdays);
  const problem = summaries.find((item) => item.warning);
  const active = Object.values(demand).map((row) =>
    Object.values(row).reduce((sum, count) => sum + count, 0)).filter(Boolean);
  const rows = [];
  for (const shift of shifts) {
    const id = shift.shift_id;
    const scopes = new Set(["", ...Object.keys(staffing.weekdays), ...Object.keys(plan.weekdays),
      ...Object.keys(staffing.days), ...Object.keys(plan.days)]);
    for (const scope of scopes) {
      const group = scope.length === 1 ? "weekdays" : "days";
      if (scope && staffing[group][scope]?.[id] === undefined && plan[group][scope]?.[id] === undefined) continue;
      const count = resolvedValue(staffing, id, scope) ?? 0;
      const rules = rulesFor(plan, id, scope);
      if (!scope && !count && !totalRoles(rules)) continue;
      rows.push({ shift, scope, count, rules });
    }
  }
  return {
    year, month, demand, rows, days: active.length,
    total: active.reduce((sum, n) => sum + n, 0), warning: problem?.warning,
  };
}
