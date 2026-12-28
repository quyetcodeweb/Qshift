import db from "../config/db.js";
import { shiftBounds } from "../../../shared/shiftTime.mjs";

export async function personalShifts(userId, { from, to, daysBack = 1, daysAhead = 60, includeReserves = false } = {}) {
  const { rows } = await db.query(`
    SELECT s.schedule_id, s.status='RESERVE' AS is_reserve, s.work_date, sh.shift_name, sh.start_time, sh.end_time,
           r.role_name, a.check_in, a.check_out, s.updated_at
    FROM schedules s JOIN employees e USING(employee_id)
    JOIN shifts sh USING(shift_id) LEFT JOIN roles r USING(role_id)
    LEFT JOIN attendance a ON a.schedule_id=s.schedule_id AND a.employee_id=e.employee_id
    WHERE e.user_id=$1 AND (s.status='PUBLISHED' OR ($6::boolean AND s.status='RESERVE'))
      AND s.work_date BETWEEN COALESCE($2::date, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - $4::int)
                          AND COALESCE($3::date, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + $5::int)
    ORDER BY s.work_date, sh.start_time, s.schedule_id`, [userId, from, to, daysBack, daysAhead, includeReserves]);
  return rows;
}

function escapeText(text) {
  return text.replaceAll("\\", "\\\\").replace(/\r\n?|\n/g, "\\n").replace(/[,;]/g, "\\$&");
}

function stamp(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
}

// RFC 5545 line length counts UTF-8 bytes, including the continuation space.
function foldLine(line) {
  let result = "", size = 0;
  for (const char of line) {
    const length = Buffer.byteLength(char);
    if (size + length > 75) {
      result += "\r\n ";
      size = 1;
    }
    result += char;
    size += length;
  }
  return result;
}

export function calendarFile(shifts, userId) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Qshift//Employee schedule//VI",
    "CALSCALE:GREGORIAN", "X-WR-CALNAME:Qshift"];
  for (const row of shifts) {
    const { start, end } = shiftBounds(row);
    const vnOffset = 7 * 3600000;
    const label = [row.shift_name, row.is_reserve ? "Dự phòng" : row.role_name].filter(Boolean).join(" · ");
    lines.push("BEGIN:VEVENT", "UID:" + userId + "-" + row.schedule_id + "@qshift",
      "DTSTAMP:" + stamp(row.updated_at), "DTSTART:" + stamp(start - vnOffset),
      "DTEND:" + stamp(end - vnOffset), "SUMMARY:" + escapeText(label), "END:VEVENT");
  }
  return [...lines, "END:VCALENDAR", ""].map(foldLine).join("\r\n");
}
