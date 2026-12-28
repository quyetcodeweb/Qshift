export function previewRequest(schedule, message, employeeId, allowUnregistered) {
  return {
    month: schedule.month, year: schedule.year, message, employeeId, allowUnregistered,
    generated_shifts: schedule.generated_shifts.map(row => ({
      work_date: String(row.work_date).slice(0, 10), shift_id: Number(row.shift_id),
      ...(row.is_reserve ? { is_reserve: true } : {}),
      employee_id: Number(row.employee_id), role_id: row.role_id ? Number(row.role_id) : null,
    })),
    assignment_details: Object.fromEntries(Object.entries(schedule.assignment_details).map(([key, cell]) => [
      key, {
        required: cell.required,
        role_requirements: (cell.role_requirements || []).map(({ role_id, role_name, required, mode }) =>
          ({ role_id, role_name, required, mode })),
      },
    ])),
  };
}

export function applyPreview(current, snapshot, changes, remove = false) {
  if (current !== snapshot || !changes.length) return current;
  if (!remove) return { ...current, generated_shifts: current.generated_shifts.concat(changes) };
  const indexes = new Set(changes.map(row => row.index));
  return { ...current, generated_shifts: current.generated_shifts.filter((_, index) => !indexes.has(index)) };
}
