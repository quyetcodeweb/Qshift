// Treat local calendar dates as day numbers. No browser/server time zone conversion.
const DAY = 86400000;

export function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function shiftBounds(shift, date = shift.work_date) {
  const day = Date.parse(date) || 0;
  const ms = value => {
    const [hour, minute, second = 0] = value.split(":").map(Number);
    return (hour * 3600 + minute * 60 + second) * 1000;
  };
  const start = day + ms(shift.start_time);
  let end = day + ms(shift.end_time);
  if (end <= start) end += DAY;
  return { start, end };
}

export function intersects(a, b) {
  return a.start < b.end && b.start < a.end;
}

export function overlaps(first, second, dayOffset = 0) {
  const a = shiftBounds(first, "1970-01-01");
  const b = shiftBounds(second, "1970-01-01");
  return intersects(a, { start: b.start + dayOffset * DAY, end: b.end + dayOffset * DAY });
}

export function scheduledTimes(row) {
  const { start, end } = shiftBounds(row);
  const local = stamp => new Date(stamp).toISOString().slice(0, 16);
  return { override_check_in: local(start), override_check_out: local(end) };
}
