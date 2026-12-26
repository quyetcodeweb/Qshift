import { shiftOverride, weekdayKey } from "../../../shared/shiftPlan.mjs";

export const DAYS_OF_WEEK = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
export const emptyPlan = { base: {}, weekdays: {}, days: {} };
export const isWeekday = (scope) => /^[1-7]$/.test(scope);
export const weekdayName = (key) => DAYS_OF_WEEK[Number(key) - 1];

export function scopeValue(plan, shiftId, scope) {
  if (!scope) return plan.base[shiftId];
  if (isWeekday(scope)) return plan.weekdays?.[scope]?.[shiftId];
  return plan.days[scope]?.[shiftId];
}

export function resolvedValue(plan, shiftId, scope) {
  const override = !scope || isWeekday(scope)
    ? scopeValue(plan, shiftId, scope)
    : shiftOverride(plan.weekdays, plan.days, shiftId, scope);
  return override ?? plan.base[shiftId];
}

export function inheritedLabel(plan, shiftId, scope) {
  if (scope && !isWeekday(scope)) {
    const key = weekdayKey(scope);
    if (plan.weekdays?.[key]?.[shiftId] !== undefined) return weekdayName(key);
  }
  return "mức chung";
}

// Setting zero people or an empty role list is intentional. Null restores inheritance.
export function setValue(plan, shiftId, scope, value) {
  const group = isWeekday(scope) ? "weekdays" : "days";
  const row = { ...(scope ? plan[group]?.[scope] : plan.base) };
  if (value === null) delete row[shiftId];
  else row[shiftId] = value;
  if (!scope) return { ...plan, base: row };
  const rows = { ...plan[group] };
  if (Object.keys(row).length) rows[scope] = row;
  else delete rows[scope];
  return { ...plan, [group]: rows };
}

export function monthDemand(staffing, shifts, year, month) {
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const demand = {};
  for (let day = 1; day <= count; day++) {
    const date = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
    demand[date] = Object.fromEntries(shifts.map(({ shift_id: id }) =>
      [id, resolvedValue(staffing, id, date) ?? 0]));
  }
  return demand;
}

export function incrementDemand(staffing, shifts) {
  const increment = (row) => Object.fromEntries(
    Object.entries(row).map(([id, count]) => [id, count + 1]),
  );
  const mapRows = (rows) => Object.fromEntries(
    Object.entries(rows).map(([key, row]) => [key, increment(row)]),
  );
  return {
    base: Object.fromEntries(shifts.map(({ shift_id: id }) => [id, (staffing.base[id] ?? 0) + 1])),
    weekdays: mapRows(staffing.weekdays),
    days: mapRows(staffing.days),
  };
}

export function recurringConfig({ plan, staffing }) {
  return { plan: { ...plan, days: {} }, staffing: { ...staffing, days: {} } };
}

export function hasValues(plan, predicate) {
  return [plan.base, ...Object.values(plan.weekdays || {}), ...Object.values(plan.days)]
    .some((row) => Object.values(row).some(predicate));
}

export function normalizeCount(value) {
  return Math.max(0, Number.parseInt(value, 10) || 0);
}
