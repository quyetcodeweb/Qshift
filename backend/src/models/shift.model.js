import db from "../config/db.js";

export const getAllShifts = async () => {
  const { rows } = await db.query("SELECT * FROM shifts");
  return rows;
};

function timeToMinutes(value) {
  const [hours = 0, minutes = 0] = String(value || "00:00")
    .slice(0, 5)
    .split(":")
    .map(Number);
  return hours * 60 + minutes;
}

function timeRanges(startTime, endTime) {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);

  if (start === end) return [];
  if (end > start) return [[start, end]];
  return [
    [start, 1440],
    [0, end],
  ];
}

function rangesOverlap(a, b) {
  return a.some(([aStart, aEnd]) =>
    b.some(([bStart, bEnd]) => aStart < bEnd && bStart < aEnd)
  );
}

async function ensureNoShiftOverlap({ start_time, end_time, excludeId = null }) {
  const { rows } = await db.query(
    excludeId
      ? "SELECT shift_id, shift_name, start_time, end_time FROM shifts WHERE shift_id <> $1"
      : "SELECT shift_id, shift_name, start_time, end_time FROM shifts",
    excludeId ? [excludeId] : []
  );
  const incoming = timeRanges(start_time, end_time);
  const conflict = rows.find((shift) =>
    rangesOverlap(incoming, timeRanges(shift.start_time, shift.end_time))
  );

  if (conflict) {
    const error = new Error(
      `Ca bị trùng thời gian với "${conflict.shift_name}" (${String(conflict.start_time).slice(0, 5)} - ${String(conflict.end_time).slice(0, 5)})`
    );
    error.statusCode = 400;
    throw error;
  }
}

export const createShift = async ({ shift_name, start_time, end_time, description, color }) => {
  await ensureNoShiftOverlap({ start_time, end_time });
  await db.query(
    "INSERT INTO shifts (shift_name, start_time, end_time, description, color) VALUES ($1, $2, $3, $4, $5)",
    [shift_name, start_time, end_time, description, color || "#2563eb"]
  );
};

export const updateShift = async (id, { shift_name, start_time, end_time, description, color }) => {
  await ensureNoShiftOverlap({ start_time, end_time, excludeId: id });
  await db.query(
    "UPDATE shifts SET shift_name=$1, start_time=$2, end_time=$3, description=$4, color=$5 WHERE shift_id=$6",
    [shift_name, start_time, end_time, description, color || "#2563eb", id]
  );
};

export const deleteShift = async (id) => {
  const result = await db.query("DELETE FROM shifts WHERE shift_id = $1", [id]);
  if (!result.rowCount) {
    const error = new Error("Shift not found");
    error.statusCode = 404;
    throw error;
  }
};
