import db from "../config/db.js";

const categories = ["availability", "schedule", "swap", "reminder", "attendance", "payroll", "other"];

export async function readPolicy() {
  const { rows } = await db.query("SELECT category, enabled_from IS NOT NULL AS enabled FROM push_policy");
  return Object.fromEntries(rows.map(row => [row.category, row.enabled]));
}

export async function updatePolicy(changes) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes) ||
      !Object.keys(changes).length || Object.entries(changes).some(([key, value]) =>
        !categories.includes(key) || typeof value !== "boolean")) return null;
  await db.query(`UPDATE push_policy SET enabled_from =
      CASE WHEN value::boolean THEN COALESCE(enabled_from, now()) ELSE NULL END
    FROM jsonb_each_text($1::jsonb) WHERE category=key`, [JSON.stringify(changes)]);
  return readPolicy();
}
