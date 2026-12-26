import database from "../config/db.js";
import { fold } from "./scheduleChat.service.js";

export function compactJson(value, limit = 22000) {
  const text = JSON.stringify(value, null, 2);
  return text.length > limit ? `${text.slice(0, limit)}\n...TRUNCATED` : text;
}

export function safeText(value) {
  return String(value || "").trim();
}

export function vietnamDateTimeParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(date)
    .reduce((map, part) => {
      map[part.type] = part.value;
      return map;
    }, {});

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function addDays(dateValue, days) {
  const date = new Date(dateValue + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function timeToMinutes(value) {
  const [hours = 0, minutes = 0] = String(value || "00:00")
    .slice(0, 5)
    .split(":")
    .map(Number);
  return hours * 60 + minutes;
}

export function isScheduleActiveNow(schedule, now) {
  const start = timeToMinutes(schedule.start_time);
  const end = timeToMinutes(schedule.end_time);

  if (start === end) return false;
  if (end > start) {
    return schedule.work_date === now.date && now.minutes >= start && now.minutes < end;
  }

  return (
    (schedule.work_date === now.date && now.minutes >= start) ||
    (addDays(schedule.work_date, 1) === now.date && now.minutes < end)
  );
}

export async function queryOrEmpty(sql, params = []) {
  try {
    const { rows } = await database.query(sql, params);
    return rows || [];
  } catch (error) {
    console.warn("[ai.service] Optional query failed:", error.message);
    return [];
  }
}

const CHAT_DATA_SOURCE_LABELS = {
  today_schedules: "Lịch làm việc đã công bố hôm nay",
  active_schedules: "Ca đang diễn ra",
  today_attendance: "Chấm công hôm nay",
  attendance_history: "Lịch sử chấm công toàn hệ thống",
  pending_requests: "Các yêu cầu đang chờ xử lý",
  admin_requests: "Toàn bộ yêu cầu vận hành",
  employees: "Danh sách và trạng thái nhân sự",
  employee_directory: "Hồ sơ và tài khoản nhân viên",
  payroll_records: "Dữ liệu bảng lương",
  schedule_scope: "Lịch đã công bố trong phạm vi đang xem",
  upcoming_schedules: "Lịch làm việc 7 ngày tới",
  shift_catalog: "Danh mục ca làm việc",
};

export function buildChatDataSources(keys = []) {
  return [...new Set(keys)]
    .filter((key) => CHAT_DATA_SOURCE_LABELS[key])
    .map((key) => ({ key, label: CHAT_DATA_SOURCE_LABELS[key] }));
}

export function normalizeVietnamese(value) {
  return fold(value);
}

export function action(type, label, path = "", description = "", prompt = "") {
  return { type, label, path, description, prompt };
}
