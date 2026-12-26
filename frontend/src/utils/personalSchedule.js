import { shiftBounds } from "../../../shared/shiftTime.mjs";

export const localClock = (now = Date.now()) => now + 7 * 3600000;
export const dateKey = clock => new Date(clock).toISOString().slice(0, 10);
export const shortDay = date => new Intl.DateTimeFormat("vi-VN", {
  timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit",
}).format(new Date(date));
export const timeRange = row => row.start_time.slice(0, 5) + " – " + row.end_time.slice(0, 5) +
  (row.end_time <= row.start_time ? " (+1)" : "");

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
      prev.check_in ||= shift.check_in;
      prev.check_out ||= shift.check_out;
    } else {
      groups.push({ ...shift, start, end });
    }
  }
  const current = groups.filter(g => g.work_date === today ||
    (g.work_date < today && g.end + 7200000 >= clock && g.end_time <= g.start_time));
  const active = current.find(g => g.check_in && !g.check_out) ||
    current.find(g => !g.check_out && g.end > clock) || current.at(-1);
  const next = groups.filter(g => g !== active && g.start > clock);
  const missed = current.filter(g => !g.check_in && clock >= g.end);
  let action = "", message = "Hôm nay bạn không có ca.";
  if (active) {
    if (active.check_out) message = "Đã hoàn thành ca làm.";
    else if (clock >= active.end) {
      if (active.check_in) {
        message = "Đã hết ca, nhớ chấm ra nhé.";
        action = "check_out";
      } else message = "Ca đã kết thúc, chưa ghi nhận giờ vào.";
    } else if (active.check_in) {
      message = "Đang làm · còn " + Math.ceil((active.end - clock) / 60000) + " phút";
    } else {
      const mins = Math.ceil((active.start - clock) / 60000);
      message = mins > 0 ? "Còn " + mins + " phút đến giờ làm." : "Ca đã bắt đầu, bạn chưa chấm vào.";
      if (mins <= 15) action = "check_in";
    }
  }
  return { active, action, message, missed, next };
}
