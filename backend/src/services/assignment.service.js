import database from "../config/db.js";
import { intersects, isCalendarDate, shiftBounds } from "../../../shared/shiftTime.mjs";

export function activeEmployee(employee) {
  const status = String(employee.status ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/đ/g, "d").trim();
  return employee.enabled !== false && ["active", "1", "dang lam viec", "probation", "thu viec"].includes(status);
}

export async function inTransaction(work) {
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function invalidAssignment(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function positive(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
    throw invalidAssignment("Mã nhân viên, ca hoặc vai trò không hợp lệ.");
  }
  return id;
}

export function normalizeAssignment(row) {
  if (row?.is_reserve != null && typeof row.is_reserve !== "boolean") {
    throw invalidAssignment("Loại phân công không hợp lệ.");
  }
  if (!isCalendarDate(row?.work_date)) throw invalidAssignment("Ngày làm việc không hợp lệ.");
  return {
    employee_id: positive(row.employee_id),
    shift_id: positive(row.shift_id),
    ...(row.is_reserve ? { is_reserve: true } : {}),
    role_id: row.is_reserve || row.role_id == null || row.role_id === "" ? null : positive(row.role_id),
    work_date: row.work_date,
  };
}

function assignmentStatus(row, status) {
  if (!row.is_reserve) return status;
  return status === "PUBLISHED" ? "RESERVE" : "DRAFT_RESERVE";
}

export function loadStaff(client = database, ids = null, lock = false) {
  return client.query(
    "SELECT e.employee_id, e.name, e.status, u.status AS enabled, " +
    "ARRAY(SELECT role_id FROM employee_role_assignments a WHERE a.employee_id=e.employee_id) AS roles " +
    "FROM employees e LEFT JOIN users u ON u.user_id=e.user_id " +
    (ids ? "WHERE e.employee_id = ANY($1::int[]) ORDER BY e.employee_id" : "ORDER BY e.name, e.employee_id") +
    (lock ? " FOR UPDATE OF e" : ""), ids ? [ids] : []);
}

// Lock each employee in the same order before reading their calendar. Two writers
// assigning different shifts to the same person must see each other's commits.
export async function checkAssignments(client, assignments, {
  exclude = [], upsertStatus, lock = true,
} = {}) {
  if (!Array.isArray(assignments)) throw invalidAssignment("Danh sách ca làm không hợp lệ.");
  const rows = assignments.map(normalizeAssignment);
  if (!rows.length) return [];
  const ids = [...new Set(rows.map(row => row.employee_id))];
  const dates = rows.map(row => row.work_date).sort();
  const { rows: staff } = await loadStaff(client, ids, lock);
  const people = new Map(staff.map(p => [p.employee_id, p]));
  const { rows: shifts } = await client.query(
    "SELECT shift_id, shift_name, start_time, end_time FROM shifts WHERE shift_id = ANY($1::int[])",
    [[...new Set(rows.map(row => row.shift_id))]]);
  const byShift = new Map(shifts.map(s => [s.shift_id, s]));
  const { rows: existing } = await client.query(
    "SELECT s.employee_id, s.shift_id, s.work_date, s.status, sh.shift_name, sh.start_time, sh.end_time " +
    "FROM schedules s JOIN shifts sh USING (shift_id) WHERE s.employee_id = ANY($1::int[]) " +
    "AND s.work_date BETWEEN $2::date - 1 AND $3::date + 1 AND NOT (s.schedule_id = ANY($4::int[]))",
    [ids, dates[0], dates.at(-1), exclude]);
  const occupied = new Map(ids.map(id => [id, []]));
  for (const row of existing) {
    occupied.get(row.employee_id).push({ ...row, bounds: shiftBounds(row) });
  }

  for (const row of rows) {
    const person = people.get(row.employee_id);
    const shift = byShift.get(row.shift_id);
    if (!person || !shift) throw invalidAssignment("Nhân viên hoặc ca làm không còn tồn tại.");
    if (!activeEmployee(person)) throw invalidAssignment(person.name + " đang nghỉ hoặc không hoạt động.");
    if (row.role_id && !person.roles.includes(row.role_id)) {
      throw invalidAssignment(person.name + " không có vai trò được giao ở " + shift.shift_name + " ngày " + row.work_date + ".");
    }
    const bounds = shiftBounds(shift, row.work_date);
    const calendar = occupied.get(row.employee_id);
    const conflict = calendar.find(other => {
      // Identical persisted rows can be updated or promoted. Never skip an incoming row.
      if (upsertStatus && other.status && other.work_date === row.work_date && other.shift_id === row.shift_id &&
          (other.status === assignmentStatus(row, upsertStatus) ||
            (upsertStatus === "PUBLISHED" && other.status === assignmentStatus(row, "DRAFT")))) return false;
      return intersects(bounds, other.bounds);
    });
    if (conflict) {
      throw invalidAssignment(person.name + " bị trùng giờ giữa " + shift.shift_name + " ngày " + row.work_date +
        " và " + conflict.shift_name + " ngày " + conflict.work_date + ".");
    }
    calendar.push({ ...row, shift_name: shift.shift_name, bounds });
  }
  return rows;
}

export async function writeAssignments(client, assignments, status, { allowUpdate = true } = {}) {
  const rows = await checkAssignments(client, assignments, { upsertStatus: allowUpdate ? status : undefined });
  if (!rows.length) return [];
  const input = JSON.stringify(rows.map(row => ({ ...row, status: assignmentStatus(row, status) })));
  const source = "jsonb_to_recordset($1::jsonb) AS x(employee_id int, shift_id int, work_date date, role_id int, status text)";
  if (status === "PUBLISHED") {
    await client.query("DELETE FROM schedules s USING " + source +
      " WHERE s.status IN ('DRAFT','DRAFT_RESERVE') AND s.employee_id=x.employee_id AND s.shift_id=x.shift_id AND s.work_date=x.work_date", [input]);
  }
  const saved = await client.query(
    "INSERT INTO schedules(employee_id, shift_id, work_date, role_id, status) " +
    "SELECT employee_id, shift_id, work_date, role_id, status FROM " + source +
    " ON CONFLICT (employee_id, work_date, shift_id, status) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING schedule_id",
    [input]);
  return saved.rows;
}
