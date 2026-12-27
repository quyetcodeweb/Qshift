import { pushNotifications } from "./push.service.js";
import { isCalendarDate } from "../../../shared/shiftTime.mjs";
import { inTransaction, invalidAssignment, writeAssignments } from "./assignment.service.js";
import { recipientEmail, sendEmail } from "./emailNotification.service.js";

async function insertRequests(client, requests, userId) {
  if (!requests.length) return [];
  const normalized = requests.map(row => {
    const count = Number(row?.count ?? 1);
    const shift_id = Number(row?.shift_id);
    const role_id = row?.role_id ? Number(row.role_id) : null;
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(shift_id) || shift_id <= 0 ||
        !isCalendarDate(row?.work_date) || (role_id !== null && (!Number.isSafeInteger(role_id) || role_id <= 0))) {
      throw invalidAssignment("Yêu cầu bổ sung cần ngày, ca và số lượng hợp lệ.");
    }
    return { shift_id, work_date: row.work_date, role_id, count };
  });
  const data = JSON.stringify(normalized);
  const source = "jsonb_to_recordset($1::jsonb) AS x(shift_id int, work_date date, role_id int, count int)";
  const { rows: invalid } = await client.query(
    "SELECT x.work_date, sh.shift_name FROM " + source +
    " LEFT JOIN shifts sh USING (shift_id) LEFT JOIN roles r USING (role_id)" +
    " WHERE sh.shift_id IS NULL OR (x.role_id IS NOT NULL AND r.role_id IS NULL)" +
    " OR x.work_date + sh.start_time <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh') LIMIT 1", [data]);
  if (invalid.length) throw invalidAssignment("Không thể yêu cầu bổ sung cho ca đã bắt đầu, ca hoặc vai trò không tồn tại ngày " + invalid[0].work_date + ".");
  const { rows } = await client.query(
    "INSERT INTO supplemental_shift_requests (shift_id, work_date, role_id, created_by)" +
    " SELECT x.shift_id, x.work_date, x.role_id, $2 FROM " + source +
    " CROSS JOIN LATERAL generate_series(1, x.count) RETURNING request_id", [data, userId]);
  return rows.map(row => row.request_id);
}

async function recordNotifications(client, messages) {
  const input = JSON.stringify(messages);
  const { rows: notifications } = await client.query(
    "INSERT INTO notifications(user_id, message, type, ref_id)" +
    " SELECT e.user_id, m.message, m.type, m.ref_id FROM employees e CROSS JOIN" +
    " jsonb_to_recordset($1::jsonb) AS m(message text, type text, ref_id int)" +
    " WHERE e.user_id IS NOT NULL RETURNING notification_id", [input]);
  const { rows } = await client.query(
    "SELECT COALESCE(NULLIF(btrim(e.email),''), NULLIF(u.username,'')) AS email, p.schedule, p.availability" +
    " FROM employees e JOIN users u USING(user_id) LEFT JOIN employee_email_preferences p USING(employee_id)");
  const mail = rows.flatMap(employee => messages.filter(m => recipientEmail(employee.email) && employee[m.preference] !== false)
    .map(m => ({ to: employee.email, subject: "Thông báo Qshift", text: m.message })));
  return { mail, notifications };
}

// Complete all database writes before contacting SMTP. Limit simultaneous deliveries.
async function deliver(mail) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return;
  let next = 0;
  async function worker() {
    while (next < mail.length) {
      const message = mail[next++];
      try {
        await sendEmail(message);
      } catch (error) {
        console.warn("[schedule] Email delivery failed:", error.message);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, mail.length) }, worker));
}

export async function publishAssignments({ shifts = [], requests = [], month, year, userId }) {
  if (!Array.isArray(shifts) || !Array.isArray(requests) || (!shifts.length && !requests.length)) {
    throw invalidAssignment("Cần ít nhất một ca làm hoặc yêu cầu bổ sung.");
  }
  if (shifts.length) {
    const period = year + "-" + String(month).padStart(2, "0") + "-";
    if (!isCalendarDate(period + "01") ||
        [...shifts, ...requests].some(row => !String(row?.work_date).startsWith(period))) {
      throw invalidAssignment("Các ca làm phải thuộc tháng cần công bố.");
    }
  }
  const { createdIds, mail, notifications } = await inTransaction(async client => {
    await writeAssignments(client, shifts, "PUBLISHED");
    const createdIds = await insertRequests(client, requests, userId);
    const messages = [];
    if (shifts.length) messages.push({
      type: "SCHEDULE_PUBLISHED", preference: "schedule", ref_id: null,
      message: "Lịch làm việc cho tháng " + month + "/" + year + " đã được công bố",
    });
    if (createdIds.length) {
      const dates = [...new Set(requests.map(r => r.work_date))].sort().join(", ");
      messages.push({
        type: "SUPPLEMENTAL_SHIFT_REQUEST", preference: "availability", ref_id: createdIds[0],
        message: "Có " + createdIds.length + " yêu cầu đăng ký bổ sung lịch làm (" + dates + ").",
      });
    }
    return { createdIds, ...await recordNotifications(client, messages) };
  });
  await Promise.all([pushNotifications(notifications), deliver(mail)]);
  return { created: createdIds.length, createdIds };
}
