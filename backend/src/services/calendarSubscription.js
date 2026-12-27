import { createHmac, timingSafeEqual } from "node:crypto";
import db from "../config/db.js";
import { validCalendarRange } from "../../../shared/calendarRange.mjs";

export function readRange(input) {
  const { from, to } = input || {};
  if (!validCalendarRange(from, to)) {
    throw Object.assign(new Error("Chọn ngày hợp lệ, từ ngày bắt đầu đến ngày kết thúc."), { statusCode: 400 });
  }
  return { from, to };
}

function purposeOf(purpose) {
  if (!["personal", "share"].includes(purpose)) {
    throw Object.assign(new Error("Loại liên kết không hợp lệ."), { statusCode: 400 });
  }
  return purpose;
}

// Store only a random identifier. Authenticated owners can recover their URLs,
// but a database export alone does not reveal usable calendar credentials.
function signature(id) {
  return createHmac("sha256", process.env.JWT_SECRET).update("qshift/calendar/v1/" + id).digest("base64url");
}

function describe(row) {
  return {
    from: row.start_date, to: row.end_date,
    path: "/personal/feed/" + row.token_id + "." + signature(row.token_id) + ".ics",
  };
}

export async function resolveSubscription(token) {
  const match = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.([A-Za-z0-9_-]{43})\.ics$/.exec(token);
  if (!match || !timingSafeEqual(Buffer.from(match[2]), Buffer.from(signature(match[1])))) return null;
  const { rows: [row] } = await db.query(
    `SELECT user_id, start_date, end_date FROM calendar_subscriptions JOIN users USING(user_id)
     WHERE token_id=$1 AND status AND role='EMPLOYEE'`, [match[1]]);
  if (!row) return null;
  return { userId: row.user_id, from: row.start_date, to: row.end_date };
}

export async function subscriptions(userId) {
  const { rows } = await db.query("SELECT * FROM calendar_subscriptions WHERE user_id=$1", [userId]);
  return Object.fromEntries(rows.map(row => [row.purpose, describe(row)]));
}

export async function saveSubscription(userId, purpose, input) {
  const { from, to } = readRange(input);
  const { rows: [row] } = await db.query(
    `INSERT INTO calendar_subscriptions(user_id, purpose, start_date, end_date) VALUES ($1, $2, $3, $4)
     ON CONFLICT(user_id,purpose) DO UPDATE SET
       start_date=excluded.start_date, end_date=excluded.end_date,
       token_id=CASE WHEN excluded.purpose='share' THEN excluded.token_id ELSE calendar_subscriptions.token_id END
     RETURNING *`, [userId, purposeOf(purpose), from, to]);
  return describe(row);
}

export async function removeSubscription(userId, purpose) {
  await db.query("DELETE FROM calendar_subscriptions WHERE user_id=$1 AND purpose=$2", [userId, purposeOf(purpose)]);
}
