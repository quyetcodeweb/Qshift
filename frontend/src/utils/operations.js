const activeStatuses = new Set(["đang làm việc", "thử việc", "probation", "active", "1"]);

export function isActiveEmployee(item) {
  return activeStatuses.has(String(item.status).trim().toLowerCase());
}

export function staffing(employees, shifts) {
  const assigned = new Set(shifts.map(item => String(item.employee_id)));
  const active = employees.filter(isActiveEmployee);
  return {
    active: active.length,
    inactive: employees.length - active.length,
    unassigned: active.filter(item => !assigned.has(String(item.employee_id))),
  };
}

function breakdown(records, start, end, suffix = "") {
  const counts = new Map();
  for (const record of records) {
    const key = String(record.effective_check_in).slice(start, end) + suffix;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts, ([label, value]) => ({ label, value }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function reviewReason(item) {
  if (!item.effective_check_in) return "Thiếu giờ vào";
  if (item.is_ended && !item.effective_check_out) return "Thiếu giờ ra";
  if (item.payroll_status === "NO_PAYABLE_TIME") return "Ngoài giờ ca";
  return "Đi trễ";
}

export function attendanceSummary(details) {
  const started = details.filter(item => item.is_started);
  const ended = started.filter(item => item.is_ended);
  const checked = started.filter(item => item.effective_check_in);
  const complete = ended.filter(item => item.effective_check_in && item.effective_check_out);
  const late = checked.filter(item => item.late_minutes > 0 || item.payroll_status === "LATE");
  const lateByEmployee = new Map();
  for (const item of late) {
    lateByEmployee.set(item.employee_id, (lateByEmployee.get(item.employee_id) || 0) + 1);
  }
  const issues = started.filter(item => item.needs_resolution)
    .sort((a,b) => a.work_date.localeCompare(b.work_date) || String(a.start_time).localeCompare(String(b.start_time)));
  const sum = (rows, field) => rows.reduce((total, item) => total + Number(item[field] || 0), 0);
  return {
    issues,
    lateByEmployee,
    upcoming: details.length - started.length,
    checkedIn: checked.length,
    completed: complete.length,
    ended: ended.length,
    late: late.length,
    lateMinutes: sum(late, "late_minutes"),
    scheduled: sum(complete, "scheduled_hours"),
    actual: sum(complete, "actual_hours"),
    early: complete.filter(item => item.early_leave_minutes > 0).length,
    byDay: breakdown(checked, 8, 10),
    byHour: breakdown(checked, 11, 13, ":00"),
    attendanceRate: started.length ? Math.round(100 * checked.length / started.length) + "%" : "—",
    completionRate: ended.length ? Math.round(100 * complete.length / ended.length) + "%" : "—",
  };
}
