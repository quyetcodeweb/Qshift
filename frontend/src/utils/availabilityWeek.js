export function completeWeeks(grid, busyDays) {
  const starts = [];
  let consecutive = 0;
  for (const key of Object.keys(grid)) {
    const entered = busyDays.includes(Number(key)) || Object.values(grid[key]).some(Boolean);
    consecutive = entered ? consecutive + 1 : 0;
    if (consecutive >= 7) starts.push(Number(key) - 6);
  }
  return starts;
}

export function weekPattern(grid, start, month, year) {
  const pattern = {};
  for (let day = start; day < start + 7; day++) {
    const index = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    pattern[index] = { ...grid[day] };
  }
  return pattern;
}

export function repeatWeek(grid, pattern, month, year) {
  const next = {};
  const changed = [];
  for (const [day, values] of Object.entries(grid)) {
    const weekday = new Date(Date.UTC(year, month - 1, Number(day))).getUTCDay();
    const source = pattern[weekday];
    const row = {};
    for (const id of Object.keys(values)) row[id] = Boolean(source[id]);
    if (Object.keys(row).some(id => row[id] !== values[id])) changed.push(day);
    next[day] = row;
  }
  return { next, changed };
}

export function suggestedWeek(grid, shifts, suggestion, month, year) {
  const normalize = text => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replaceAll("đ","d");
  const times = shifts.filter(shift => normalize(shift.shift_name).split(/\s+/).includes(suggestion.time));
  if (times.length !== 1) return null;
  const next = {};
  const changed = [];
  for (const day of Object.keys(grid)) {
    const weekday = new Date(Date.UTC(year, month - 1, Number(day))).getUTCDay();
    const all = suggestion.weekend && [0,6].includes(weekday);
    next[day] = {};
    for (const { shift_id } of shifts) {
      const value = !suggestion.except.includes(Number(day)) && (all || shift_id === times[0].shift_id);
      next[day][shift_id] = value;
      if (grid[day][shift_id] !== value && !changed.includes(day)) changed.push(day);
    }
  }
  const description = times[0].shift_name + " mỗi ngày" + (suggestion.weekend ? ", cuối tuần cả ngày" : "") +
    (suggestion.except.length ? ", bận ngày " + suggestion.except.join(", ") : "");
  return { next, changed, description };
}
