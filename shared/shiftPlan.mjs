// ISO weekday keys are "1" (Monday) through "7" (Sunday).
// Work dates are calendar dates, so keep local time zones out of the calculation.
export function weekdayKey(date) {
  return String(new Date(date + "T00:00:00Z").getUTCDay() || 7);
}

export function shiftOverride(weekdays, days, shiftId, date) {
  return days?.[date]?.[shiftId] ?? weekdays?.[weekdayKey(date)]?.[shiftId];
}
