import { isCalendarDate } from "./shiftTime.mjs";

export function validCalendarRange(from, to) {
  return isCalendarDate(from) && isCalendarDate(to) && from >= "0001-01-01" && from <= to;
}

export function monthRange(today, offset = 0) {
  const date = new Date(today);
  const first = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1);
  const last = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset + 1, 0);
  const key = ms => new Date(ms).toISOString().slice(0, 10);
  return { from: key(first), to: key(last) };
}
