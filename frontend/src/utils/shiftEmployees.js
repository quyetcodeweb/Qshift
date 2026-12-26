export function isRegisteredForShift(availability, employeeId, dateStr, shiftId) {
  const shifts = availability?.[employeeId]?.[String(dateStr).slice(0, 10)];
  return shifts?.some((id) => Number(id) === Number(shiftId)) ?? false;
}

export function employeeOptionsForCell(
  employees,
  assigned,
  availability,
  dateStr,
  shiftId,
) {
  const assignedIds = new Set(assigned.map((row) => Number(row.employee_id)));
  return employees
    .filter((employee) => !assignedIds.has(Number(employee.employee_id)))
    .map(({ employee_id, name }) => ({
      value: employee_id,
      label: isRegisteredForShift(availability, employee_id, dateStr, shiftId)
        ? `${name} (đăng ký)`
        : name,
    }));
}
