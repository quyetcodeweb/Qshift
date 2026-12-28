import db from "../config/db.js";
import { matchRoles } from "../../../shared/roleMatching.mjs";
import { overlaps } from "../../../shared/shiftTime.mjs";
import { loadStaff, activeEmployee as active } from "./assignment.service.js";
import { previewCommand } from "./previewCommand.service.js";

const key = item => item.work_date + "_" + item.shift_id;
const id = n => Number.isSafeInteger(n) && n > 0;
const byTime = (a, b) => a.work_date.localeCompare(b.work_date) || a.start_time.localeCompare(b.start_time);
const dateLabel = date => date.slice(8) + "/" + date.slice(5, 7);
const label = row => dateLabel(row.work_date) + " · " + row.shift_name;
const requiredGaps = cell => cell.roles.filter(r => r.mode === "required" && r.shortfall);
const reserved = cell => requiredGaps(cell).reduce((n, r) => n + r.shortfall, 0);
const rolesLabel = cell => requiredGaps(cell).map(r => r.shortfall + " " + r.role_name).join(", ");

function check(valid) {
  if (!valid) throw Object.assign(new Error("Dữ liệu xem trước không hợp lệ hoặc đã thay đổi. Hãy tạo lại bản xem trước."), { statusCode: 400 });
}

function inScope(row, command) {
  return (!command.person || !row.employee_id || row.employee_id === command.person.employee_id) &&
    (!command.shiftId || row.shift_id === command.shiftId) &&
    (!command.date || row.work_date === command.date) &&
    (!command.days || command.days.includes(new Date(row.work_date).getUTCDay()));
}

function conflict(row, other) {
  const offset = (Date.parse(other.work_date) - Date.parse(row.work_date)) / 86400000;
  return Math.abs(offset) <= 1 && overlaps(row, other, offset);
}

function group(rows, getKey) {
  const map = new Map();
  for (const row of rows) {
    const k = getKey(row);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  }
  return map;
}

export function planPreview(input, command, data) {
  const { generated_shifts: rows, assignment_details: details, month, year } = input;
  const { employees, shifts, registrations, existing } = data;
  const staff = new Map(employees.map(e => [e.employee_id, e]));
  const shiftMap = new Map(shifts.map(s => [s.shift_id, s]));
  const first = year + "-" + String(month).padStart(2, "0") + "-";
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const validDate = date => typeof date === "string" && date.startsWith(first) &&
    /^\d{4}-\d\d-\d\d$/.test(date) && +date.slice(-2) > 0 && +date.slice(-2) <= lastDay;
  check(Array.isArray(rows) && details && typeof details === "object" && !Array.isArray(details));
  const preview = rows.map(row => {
    check(validDate(row?.work_date) && staff.has(row.employee_id) && shiftMap.has(row.shift_id) &&
      (row.role_id == null || id(row.role_id)));
    return { ...row, ...shiftMap.get(row.shift_id) };
  });
  if (command.action === "remove") {
    check(command.person?.employee_id);
    const removals = preview.flatMap((row, index) => inScope(row, command)
      ? [{ ...row, index, employee_name: command.person.name }] : []).sort(byTime);
    return {
      answer: removals.length
        ? "Đề xuất xóa " + removals.length + " lượt của " + command.person.name + ". Hãy kiểm tra trước khi áp dụng."
        : "Không có phân công phù hợp của " + command.person.name + " trong phạm vi này.",
      removals,
    };
  }
  const primary = preview.filter(row => !row.is_reserve);
  const scoped = primary.filter(r => inScope(r, command));
  if (command.action === "counts") {
    const counts = group(scoped, r => r.employee_id);
    const report = (command.person ? [command.person] : employees.filter(e => active(e) || counts.has(e.employee_id)))
      .map(e => ({ title: e.name, count: counts.get(e.employee_id)?.length || 0 }))
      .sort((a, b) => a.count - b.count).map(r => ({ title: r.title, detail: r.count + " ca" }));
    return { answer: command.person ? "Số ca trong phạm vi đã chọn" :
      "Có " + scoped.length + " lượt xếp trong phạm vi đã chọn, theo thứ tự từ ít ca đến nhiều ca.", report };
  }
  const occupied = group(existing.map(r => ({ ...r, ...shiftMap.get(r.shift_id) })), r => r.employee_id);
  if (command.action === "conflicts") {
    const report = [];
    for (const row of preview) {
      const otherRows = occupied.get(row.employee_id) || [];
      for (const other of otherRows) {
        if ((inScope(row, command) || (other.preview && inScope(other, command))) && conflict(row, other)) {
          report.push({ title: staff.get(row.employee_id).name + " · " + label(row),
            detail: "Trùng " + label(other) + (other.preview ? "" : " (lịch đã lưu)") });
        }
      }
      otherRows.push({ ...row, preview: true });
      occupied.set(row.employee_id, otherRows);
    }
    return { answer: report.length ? "Tìm thấy " + report.length + " cặp ca trùng giờ." : "Không phát hiện ca trùng giờ trong phạm vi đã chọn.", report };
  }

  const assigned = group(primary, key);
  const cells = [];
  for (const [k, detail] of Object.entries(details)) {
    const [work_date, shiftId] = k.split("_");
    const shift = shiftMap.get(Number(shiftId));
    const requirements = detail?.role_requirements ?? [];
    check(validDate(work_date) && shift && k === work_date + "_" + shift.shift_id &&
      id(detail?.required) && Array.isArray(requirements) &&
      requirements.every(r => id(r?.role_id) && id(r.required) && ["required", "preferred"].includes(r.mode)) &&
      requirements.reduce((sum, r) => sum + r.required, 0) <= detail.required);
    const current = assigned.get(k) || [];
    const roles = requirements.map(r => {
      const count = current.filter(row => row.role_id === r.role_id).length;
      return { ...r, assigned: count, shortfall: Math.max(0, r.required - count) };
    });
    const cell = { work_date, ...shift, roles, open: Math.max(0, detail.required - current.length), current };
    if (inScope(cell, command) && (cell.open || reserved(cell))) cells.push(cell);
  }
  // Only an explicit employee + date + shift may add an extra position.
  // Ordinary gap-filling never exceeds the configured headcount.
  if (command.explicit && command.person && command.date && command.shiftId && !cells.length) {
    const shift = shiftMap.get(command.shiftId);
    check(shift && validDate(command.date));
    cells.push({ ...shift, work_date: command.date, roles: [], open: 1, current: [], extra: true });
  }
  cells.sort(byTime);
  if (!cells.length) return { answer: "Không có ca thiếu người hoặc vai trò bắt buộc trong phạm vi này." };
  if (command.action === "gaps") {
    const report = cells.map(cell => ({
      title: label(cell),
      detail: [cell.open ? "Thiếu " + cell.open + " người" : "Đủ người", rolesLabel(cell)].filter(Boolean).join(" · "),
    }));
    return { answer: "Có " + cells.length + " ca thiếu người hoặc vai trò bắt buộc.", report };
  }

  const { person } = command;
  if (person && !active(person)) return { answer: person.name + " hiện không hoạt động nên chưa thể xếp ca." };
  const candidates = person ? [person] : employees.filter(active);
  const qualifications = new Map(candidates.map(e => [e.employee_id, new Set(e.roles)]));
  const registered = new Set(registrations.map(r => key(r) + "_" + r.employee_id));
  const load = new Map();
  function occupy(row) {
    const employee = row.employee_id;
    if (!occupied.has(employee)) occupied.set(employee, []);
    occupied.get(employee).push(row);
    if (!row.is_reserve) load.set(employee, (load.get(employee) || 0) + 1);
  }
  preview.forEach(occupy);
  const additions = [];
  const isRegistered = (cell, employee) => registered.has(key(cell) + "_" + employee);
  const override = person && input.allowUnregistered === true;
  function blocked(cell, employee) {
    if (cell.current.some(r => r.employee_id === employee)) return "Đã có trong ca này";
    const overlap = occupied.get(employee)?.find(r => conflict(cell, r));
    if (overlap) return "Trùng giờ với " + label(overlap);
    if (!override && !isRegistered(cell, employee)) return "Chưa đăng ký";
    return "";
  }
  function add(cell, employee_id, role_id) {
    const { work_date, shift_id, shift_name, start_time, end_time } = cell;
    const row = { work_date, shift_id, shift_name, start_time, end_time, employee_id,
      employee_name: staff.get(employee_id).name, role_id,
      role_name: cell.roles.find(r => r.role_id === role_id)?.role_name || null,
      status: "DRAFT", registered: isRegistered(cell, employee_id), ...(cell.extra ? { extra: true } : {}) };
    additions.push(row);
    occupy(row);
    cell.open--;
    cell.added = true;
  }

  // Protect mandatory slots across overlapping shifts before filling general openings.
  for (const mode of ["required", "preferred", "general"]) {
    for (const cell of cells) {
      const limit = cell.open - (mode === "required" ? 0 : reserved(cell));
      if (limit <= 0) continue;
      const roles = cell.roles.filter(r => r.mode === mode && r.shortfall);
      if (mode !== "general" && !roles.length) continue;
      const eligible = candidates.map(e => e.employee_id).filter(employee => !blocked(cell, employee))
        .sort((a, b) => (load.get(a) || 0) - (load.get(b) || 0) || a - b);
      if (mode === "general") {
        for (const employee of eligible.slice(0, limit)) add(cell, employee, null);
      } else {
        const matches = new Map();
        matchRoles(roles, eligible, qualifications, matches, mode);
        let remaining = limit;
        for (const [employee, roleId] of matches) {
          if (remaining > 0) {
            add(cell, employee, roleId);
            remaining--;
          } else {
            // Manual assignments without a role can leave fewer openings than role gaps.
            const role = roles.find(r => r.role_id === roleId);
            role.assigned--;
            role.shortfall++;
          }
        }
      }
    }
  }
  const report = [];
  let allowRetry = false;
  for (const cell of cells) {
    if (!cell.open && !reserved(cell)) continue;
    let reason = !cell.open ? "Đã đủ người, cần đổi vai trò" : person && !cell.added && blocked(cell, person.employee_id);
    if (reason === "Chưa đăng ký") allowRetry = true;
    if (!reason) reason = person && !cell.added ? "Không có vai trò bắt buộc" : "Còn thiếu " + cell.open + " người phù hợp";
    report.push({ title: label(cell), detail: [reason, rolesLabel(cell)].filter(Boolean).join(" · ") });
  }
  return {
    answer: additions.length ? "Đề xuất thêm " + additions.length + " lượt" + (person ? " cho " + person.name : "") + "."
      : "Chưa có lượt nào có thể bổ sung" + (person ? " cho " + person.name : "") + ".",
    additions: additions.sort(byTime), report, allowRetry,
  };
}

export async function assistPreview(input, callAI) {
  const { message, month, year } = input || {};
  check(typeof message === "string" && message.trim() && message.length <= 500 &&
    id(month) && month <= 12 && id(year) && year >= 2000 && year <= 2100);
  const first = year + "-" + String(month).padStart(2, "0") + "-01";
  const [staff, shifts] = await Promise.all([
    loadStaff(db),
    db.query("SELECT shift_id, shift_name, start_time, end_time FROM shifts ORDER BY start_time, shift_id"),
  ]);
  const command = await previewCommand(input, first, shifts.rows, staff.rows, callAI);
  if (command.answer) return command;
  const [registrations, existing] = await Promise.all([
    db.query("SELECT employee_id, shift_id, work_date FROM employee_availability " +
      "WHERE work_date >= $1::date AND work_date < $1::date + interval '1 month'", [first]),
    db.query("SELECT employee_id, shift_id, work_date FROM schedules WHERE status IN ('DRAFT','PUBLISHED','DRAFT_RESERVE','RESERVE') " +
      "AND work_date BETWEEN $1::date - 1 AND $1::date + interval '1 month'", [first]),
  ]);
  return planPreview(input, command, { employees: staff.rows, shifts: shifts.rows,
    registrations: registrations.rows, existing: existing.rows });
}
