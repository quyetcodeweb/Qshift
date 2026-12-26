import database from "../config/db.js";

export async function getShiftsByIds(shiftIds) {
  if (!shiftIds || shiftIds.length === 0) return [];

  const query = `
    SELECT shift_id, shift_name, start_time, end_time 
    FROM shifts 
    WHERE shift_id = ANY($1::int[])
  `;

  const { rows: shifts } = await database.query(query, [shiftIds]);
  return shifts;
}

export async function getEmployeeAvailability(month, year) {
  const query = `
    SELECT DISTINCT 
      ea.employee_id,
      ea.shift_id,
      TO_CHAR(ea.work_date, 'YYYY-MM-DD') as work_date
    FROM employee_availability ea
    WHERE EXTRACT(MONTH FROM ea.work_date) = $1 AND EXTRACT(YEAR FROM ea.work_date) = $2
  `;

  const { rows: availability } = await database.query(query, [month, year]);
  return availability;
}

export async function getShiftRoleRequirements(shiftIds) {
  const query = `
    SELECT 
      srr.id,
      srr.shift_id,
      srr.role_id,
      srr.day_of_week,
      srr.required_count,
      r.role_name,
      r.color
    FROM shift_role_requirements srr
    LEFT JOIN roles r ON srr.role_id = r.role_id
    WHERE srr.shift_id = ANY($1::int[])
  `;

  const { rows: requirements } = await database.query(query, [shiftIds]);
  return requirements;
}

/**
 * Get all active schedule settings
 */
export async function getScheduleSettings() {
  const query = `
    SELECT * FROM schedule_settings LIMIT 1
  `;

  const { rows: settings } = await database.query(query);
  return settings[0] || {
    balance_scheduling: false,
    prefer_consecutive_shifts: false,
    balance_by_workday: false,
    allow_role_fallback: false,
    productivity_attention: false
  };
}
