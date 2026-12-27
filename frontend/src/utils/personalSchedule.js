import { shiftBounds } from "../../../shared/shiftTime.mjs";

const CHECK_IN_WINDOW = 15 * 60000;
export const localClock = (now = Date.now()) => now + 7 * 3600000;
export const dateKey = clock => new Date(clock).toISOString().slice(0, 10);
export const shortDay = date => new Intl.DateTimeFormat("vi-VN", {
  timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit",
}).format(new Date(date));
export const timeRange = row => row.start_time.slice(0, 5) + " – " + row.end_time.slice(0, 5) +
  (row.end_time <= row.start_time ? " (+1)" : "");

export function durationLabel(ms) {
  const minutes = Math.max(0, Math.ceil(ms / 60000));
  const hours = Math.floor(minutes / 60);
  return [hours && hours + " giờ", (minutes % 60 || !hours) && minutes % 60 + " phút"].filter(Boolean).join(" ");
}

// Count published shifts by their start date, including the full overnight duration.
export function scheduleWeek(shifts, clock) {
  const start = Date.parse(dateKey(clock));
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = dateKey(start + index * 86400000);
    return { date, rows: shifts.filter(row => row.work_date === date) };
  });
  const rows = days.flatMap(day => day.rows);
  const duration = rows.reduce((total, row) => {
    const { start, end } = shiftBounds(row);
    return total + end - start;
  }, 0);
  return { days, count: rows.length, duration };
}

export function agenda(shifts, clock) {
  const today = dateKey(clock);
  const groups = [];
  for (const shift of shifts) {
    const { start, end } = shiftBounds(shift);
    if (shift.work_date < today && (shift.end_time > shift.start_time || end + 7200000 < clock)) continue;
    const prev = groups.at(-1);
    if (prev && prev.end === start && prev.work_date === shift.work_date) {
      prev.end = end;
      prev.end_time = shift.end_time;
      prev.shift_name += " + " + shift.shift_name;
      if (shift.role_name && !prev.roles.includes(shift.role_name)) {
        prev.roles.push(shift.role_name);
        prev.role_name = prev.roles.join(" / ");
      }
      prev.check_in ||= shift.check_in;
      prev.check_out ||= shift.check_out;
    } else {
      groups.push({ ...shift, start, end, roles: shift.role_name ? [shift.role_name] : [] });
    }
  }
  const current = groups.filter(g => g.work_date === today ||
    (g.work_date < today && g.end + 7200000 >= clock && g.end_time <= g.start_time));
  const active = current.find(g => g.check_in && !g.check_out) ||
    current.find(g => !g.check_out && g.end > clock) || current.at(-1);
  const next = groups.filter(g => g !== active && g.start > clock);
  const missed = current.filter(g => !g.check_in && clock >= g.end);
  const base = { active, missed, next, action: "" };
  if (!active) return { ...base, label: "Hôm nay không có ca" };
  const entry = active.check_in && "Vào lúc " + String(active.check_in).slice(11, 16);
  if (active.check_out) {
    const exit = "Ra lúc " + String(active.check_out).slice(11, 16);
    return { ...base, label: "Đã hoàn thành", message: [entry, exit].filter(Boolean).join(" · ") };
  }
  if (clock >= active.end) {
    return active.check_in
      ? { ...base, label: "Đã hết ca", message: entry + " · Nhớ chấm ra nhé.", action: "check_out" }
      : { ...base, label: "Đã hết ca", message: "Chưa ghi nhận giờ vào." };
  }
  if (active.check_in) {
    const elapsed = Math.max(0, clock - active.start);
    return {
      ...base, label: entry, progress: elapsed / (active.end - active.start),
      message: clock < active.start ? "Ca sắp bắt đầu." : "Còn " + durationLabel(active.end - clock) + " nữa là hết ca",
    };
  }
  const until = active.start - clock;
  if (until <= 0) {
    return { ...base, label: "Ca đang diễn ra", message: "Bạn chưa chấm vào.", action: "check_in" };
  }
  return {
    ...base, label: "Ca sắp tới", message: "Còn " + durationLabel(until) + " đến giờ làm",
    action: until <= CHECK_IN_WINDOW ? "check_in" : "",
    opensAt: until > CHECK_IN_WINDOW ? new Date(active.start - CHECK_IN_WINDOW).toISOString().slice(11, 16) : null,
  };
}
