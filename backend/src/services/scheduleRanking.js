import { intersects } from "../../../shared/shiftTime.mjs";

// The two adjacency settings share the existing 15-minute tolerance, including overnight.
const gapLimit = 15 * 60 * 1000;

function consecutiveLength(booked, bounds) {
  let length = 1;
  let { start, end } = bounds;
  // Entries are sorted by start and the candidate has already passed the overlap check.
  for (let i = booked.length - 1; i >= 0; i--) {
    const shift = booked[i].bounds;
    if (shift.end > start) continue;
    if (start - shift.end > gapLimit) break;
    start = shift.start;
    length++;
  }
  for (const { bounds: shift } of booked) {
    if (shift.start < end) continue;
    if (shift.start - end > gapLimit) break;
    end = shift.end;
    length++;
  }
  return length;
}

export function rankCandidates(ids, cell, calendar, monthlyCounts, monthlyDays, settings) {
  const { productivity_attention, prefer_consecutive_shifts, balance_by_workday, balance_scheduling } = settings;
  // Rank once per candidate, not once per comparison in the sort.
  const scores = ids.map(id => {
    const booked = calendar.get(id).filter(item => !item.reserve);
    const length = productivity_attention || prefer_consecutive_shifts
      ? consecutiveLength(booked, cell.bounds) : 1;
    const workedToday = monthlyDays.get(id).has(cell.date);
    const linked = prefer_consecutive_shifts && length > 1;
    // When balancing too, allow a one-shift tie to complete a pair. A larger
    // difference still favors the lighter workload.
    const pair = linked && length === 2;
    return {
      id,
      fatigue: productivity_attention && length >= 3 ? 1 : 0,
      days: balance_by_workday ? monthlyDays.get(id).size - Number(pair && workedToday) : 0,
      shifts: balance_scheduling ? (monthlyCounts[id] || 0) - Number(pair) : 0,
      continuity: !prefer_consecutive_shifts ? 0 : linked ? 0 : workedToday ? 2 : 1,
    };
  });
  return scores.sort((a,b) => a.fatigue - b.fatigue || a.days - b.days || a.shifts - b.shifts ||
    a.continuity - b.continuity || a.id - b.id).map(item => item.id);
}

function replacement(calendar, oldCell, newCell) {
  const rest = calendar.filter(cell => cell !== oldCell);
  if (rest.some(cell => intersects(cell.bounds, newCell.bounds))) return null;
  const main = rest.filter(item => !item.reserve);
  const before = consecutiveLength(main, oldCell.bounds);
  const after = consecutiveLength(main, newCell.bounds);
  // Do not introduce a longer run of three or more shifts during cleanup.
  if (after >= 3 && after > before) return null;
  const links = bounds => main.filter(({ bounds: other }) =>
    Math.min(Math.abs(bounds.start - other.end), Math.abs(other.start - bounds.end)) <= gapLimit
  ).length;
  return { gain: links(newCell.bounds) - links(oldCell.bounds), rest };
}

// Only trade two generated positions on the same date. Each person retains their
// daily, weekly and monthly totals. A position keeps its original role.
export function closeScheduleGaps(generated, cells, calendar, availability, qualifications) {
  const byKey = new Map(cells.map(cell => [cell.date + "_" + cell.shiftId, cell]));
  const byDate = new Map();
  for (const row of generated) {
    if (!byDate.has(row.work_date)) byDate.set(row.work_date, []);
    byDate.get(row.work_date).push({ row, cell: byKey.get(row.work_date + "_" + row.shift_id) });
  }
  const accepts = (id, row) => availability[id]?.[row.work_date]?.has(row.shift_id) &&
    (!row.role_id || qualifications.get(id).has(row.role_id));
  const byStart = (a, b) => a.bounds.start - b.bounds.start;
  for (const positions of byDate.values()) {
    for (let i = 0; i < positions.length; i++) {
      const a = positions[i];
      for (let j = i + 1; j < positions.length; j++) {
        const b = positions[j];
        const x = a.row.employee_id, y = b.row.employee_id;
        if (x === y || a.cell === b.cell || !accepts(x,b.row) || !accepts(y,a.row)) continue;
        const left = replacement(calendar.get(x), a.cell, b.cell);
        if (!left) continue;
        const right = replacement(calendar.get(y), b.cell, a.cell);
        if (!right || left.gain + right.gain <= 0) continue;
        calendar.set(x, [...left.rest, b.cell].sort(byStart));
        calendar.set(y, [...right.rest, a.cell].sort(byStart));
        a.row.employee_id = y;
        b.row.employee_id = x;
        break;
      }
    }
  }
}
