import { matchRoles } from "../../../shared/roleMatching.mjs";
import { isRegisteredForShift } from "./shiftEmployees.js";

import { weekdayKey } from "../../../shared/shiftPlan.mjs";
import { resolvedValue, setValue } from "./shiftPlan.js";

export const shortDate = (date) => date.slice(5).split("-").reverse().join("/");
export const totalRoles = (rules) => Object.values(rules || {})
  .reduce((sum, role) => sum + role.required_count, 0);

export function rulesFor(plan, shiftId, scope) {
  return resolvedValue(plan, shiftId, scope) ?? {};
}

export const setRules = setValue;

export function copyRules(plan, source, target, scope, includeOverrides) {
  let next = setRules(plan, target, scope, rulesFor(plan, source, scope));
  if (!scope && includeOverrides) {
    for (const [key, row] of Object.entries({ ...plan.weekdays, ...plan.days })) {
      next = setRules(next, target, key, row[source] ?? null);
    }
  }
  return next;
}

export function describeAllocations(shifts, demand, base, days = {}, weekdays = {}) {
  const plan = { base, days, weekdays };
  return shifts.map((shift) => {
    const id = shift.shift_id;
    const total = totalRoles(base[id]);
    const entries = Object.entries(demand).map(([date, day]) => ({
      date, count: Number(day[id]) || 0,
      weekday: weekdayKey(date),
      custom: days[date]?.[id] !== undefined,
      weekly: weekdays[weekdayKey(date)]?.[id] !== undefined,
      allocated: totalRoles(rulesFor(plan, id, date)),
    }));
    const counts = entries.filter((item) => !item.custom && !item.weekly && item.count > 0)
      .map((item) => item.count);
    const min = counts.length ? Math.min(...counts) : 0;
    const max = counts.length ? Math.max(...counts) : 0;
    const invalid = entries.filter((item) => item.count > 0 && item.count < item.allocated);
    const first = invalid[0];
    const warning = first
      ? `${shift.shift_name} ngày ${shortDate(first.date)} đã phân bổ ${first.allocated} vị trí nhưng chỉ cần ${first.count} người.` +
        (invalid.length > 1 ? ` Còn ${invalid.length - 1} ngày vượt nhu cầu.` : "")
      : "";
    const customCount = entries.filter((item) => item.custom).length +
      Object.values(weekdays).filter((row) => row[id] !== undefined).length;
    return { shift, min, max, total, warning, entries, customCount, invalid };
  });
}

export function registrationWarnings(summaries, plan, availability, employeeRoles) {
  const qualifications = new Map(Object.entries(employeeRoles).map(([id, roles]) =>
    [Number(id), new Set(roles.map((role) => Number(role.role_id)))],
  ));
  const staff = Object.keys(availability).map(Number);
  const warnings = [];
  for (const { shift, entries } of summaries) {
    const shiftId = shift.shift_id;
    for (const { date, count } of entries) {
      if (!count) continue;
      const ids = staff.filter((id) => isRegisteredForShift(availability, id, date, shiftId));
      const roles = Object.entries(rulesFor(plan, shiftId, date)).map(([id, role]) => ({
        ...role, role_id: Number(id), assigned: 0, shortfall: role.required_count,
      }));
      const matches = new Map();
      for (const mode of ["required", "preferred"]) {
        matchRoles(roles, ids, qualifications, matches, mode);
      }
      const gaps = roles.filter((role) => role.shortfall > 0);
      if (gaps.length || ids.length < count) {
        const detail = gaps.map((role) =>
          `${role.role_name} ${role.assigned}/${role.required_count}${role.mode === "preferred" ? " (ưu tiên)" : " (bắt buộc)"}`,
        );
        warnings.push({ shift, date, message: [`${ids.length}/${count} người đăng ký`, ...detail].join(" · ") });
      }
    }
  }
  return warnings.sort((a, b) => a.date.localeCompare(b.date));
}

export function makeTemplate(plan, includeDays = false, staffing) {
  function layers(value) {
    const days = includeDays ? Object.fromEntries(
      Object.entries(value.days).map(([date, row]) => [date.slice(-2), row]),
    ) : {};
    return { base: value.base, weekdays: value.weekdays || {}, days };
  }
  return { ...layers(plan), ...(staffing ? { staffing: layers(staffing) } : {}) };
}

export function restoreTemplate(template, demand, shifts, roles) {
  const dates = new Map(Object.keys(demand).map((date) => [date.slice(-2), date]));
  const shiftIds = new Set(shifts.map((shift) => String(shift.shift_id)));
  const names = new Map(roles.map((role) => [String(role.role_id), role.role_name]));
  const skipped = new Set();
  function restoreShifts(source) {
    const result = {};
    for (const [id, rules] of Object.entries(source)) {
      if (!shiftIds.has(id)) {
        skipped.add(`ca #${id}`);
        continue;
      }
      if (typeof rules === "number") {
        result[id] = rules;
        continue;
      }
      const filtered = {};
      for (const [roleId, rule] of Object.entries(rules)) {
        if (names.has(roleId)) filtered[roleId] = { ...rule, role_name: names.get(roleId) };
        else skipped.add(rule.role_name || `vai trò #${roleId}`);
      }
      if (!Object.keys(rules).length || Object.keys(filtered).length) result[id] = filtered;
    }
    return result;
  }
  function restoreLayers(value) {
    const weekdays = Object.fromEntries(Object.entries(value.weekdays || {})
      .map(([key, row]) => [key, restoreShifts(row)]));
    const days = {};
    for (const [day, row] of Object.entries(value.days)) {
      if (!dates.has(day)) skipped.add(`ngày ${day}`);
      else days[dates.get(day)] = restoreShifts(row);
    }
    return { base: restoreShifts(value.base), weekdays, days };
  }
  const plan = restoreLayers(template);
  const staffing = template.staffing ? restoreLayers(template.staffing) : undefined;
  return { plan, staffing, skipped: [...skipped] };
}

export function getMandatoryGaps(requirements, assigned) {
  return requirements
    .filter((role) => role.mode !== "preferred")
    .map((role) => {
      const count = assigned.filter((row) => Number(row.role_id) === Number(role.role_id)).length;
      return { ...role, assigned: count, shortfall: Math.max(0, role.required - count) };
    })
    .filter((role) => role.shortfall > 0);
}
