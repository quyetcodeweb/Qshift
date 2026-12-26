export class RoleAllocationError extends Error {}

export function planRoles(requirements, capacity, shiftName, date) {
  const total = requirements.reduce((sum, role) => sum + role.required_count, 0);
  if (total > capacity) {
    throw new RoleAllocationError(
      `${shiftName} ngày ${date.split("-").reverse().join("/")}: đã phân bổ ${total} vị trí nhưng chỉ cần ${capacity} người.`,
    );
  }
  return requirements.map(({ role_id, role_name, mode, required_count }) => ({
    role_id, role_name, mode, required: required_count, assigned: 0,
    shortfall: required_count,
  }));
}

const isMap = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const validId = (key) => /^[1-9]\d*$/.test(key) && Number.isSafeInteger(Number(key));

export function isRoleMap(roles) {
  return isMap(roles) && Object.entries(roles).every(([id, rule]) =>
    validId(id) && isMap(rule) && Number.isSafeInteger(rule.required_count) &&
    rule.required_count > 0 && ["preferred", "required"].includes(rule.mode) &&
    (rule.role_name === undefined || typeof rule.role_name === "string"),
  );
}

function validLayers(layers, validate) {
  const validShifts = (shifts) => isMap(shifts) &&
    Object.entries(shifts).every(([id, value]) => validId(id) && validate(value));
  const validGroup = (group, pattern) => isMap(group) &&
    Object.entries(group).every(([key, shifts]) => pattern.test(key) && validShifts(shifts));
  return isMap(layers) && validShifts(layers.base) &&
    (layers.weekdays === undefined || validGroup(layers.weekdays, /^[1-7]$/)) &&
    validGroup(layers.days, /^(0[1-9]|[12]\d|3[01])$/);
}

function hasValue(layers, predicate) {
  return [layers.base, ...Object.values(layers.weekdays || {}), ...Object.values(layers.days)]
    .some((shifts) => Object.values(shifts).some(predicate));
}

export function isTemplatePlan(plan) {
  if (!validLayers(plan, isRoleMap)) return false;
  if (plan.staffing !== undefined) {
    return validLayers(plan.staffing, (n) => Number.isSafeInteger(n) && n >= 0) &&
      hasValue(plan.staffing, (n) => n > 0);
  }
  return hasValue(plan, (roles) => Object.keys(roles).length > 0);
}
