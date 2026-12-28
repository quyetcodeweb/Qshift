import { readFile } from "node:fs/promises";
import pool from "../config/db.js";

const migrations = [
  new URL("../../Qshift.sql", import.meta.url),
  new URL("../../migrations/002_role_templates.sql", import.meta.url),
  new URL("../../migrations/003_employee_tools.sql", import.meta.url),
  new URL("../../migrations/004_market_policy.sql", import.meta.url),
  new URL("../../migrations/005_qq_library.sql", import.meta.url),
  new URL("../../migrations/006_push_policy.sql", import.meta.url),
  new URL("../../migrations/007_calendar_subscriptions.sql", import.meta.url),
  new URL("../../migrations/008_schedule_reserves.sql", import.meta.url),
  new URL("../../migrations/009_schedule_card_notes.sql", import.meta.url),
];

export async function applySchema(client) {
  await client.query(`CREATE TABLE IF NOT EXISTS qshift_migrations (
    version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const { rows } = await client.query("SELECT version FROM qshift_migrations");
  const applied = new Set(rows.map((row) => row.version));
  for (const [index, file] of migrations.entries()) {
    const version = index + 1;
    if (applied.has(version)) continue;
    await client.query(await readFile(file, "utf8"));
    await client.query("INSERT INTO qshift_migrations (version) VALUES ($1)", [version]);
  }
}

export async function runMigrations() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize concurrent starts, including through Neon's transaction pooler.
    await client.query("SELECT pg_advisory_xact_lock(80462015)");
    await applySchema(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
