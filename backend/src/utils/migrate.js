import { readFile } from "node:fs/promises";
import pool from "../config/db.js";

export async function applySchema(client) {
  const sql = await readFile(new URL("../../Qshift.sql", import.meta.url), "utf8");
  await client.query(sql);
}

export async function runMigrations() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize concurrent starts, including through Neon's transaction pooler.
    await client.query("SELECT pg_advisory_xact_lock(80462015)");
    await client.query(`CREATE TABLE IF NOT EXISTS qshift_migrations (
      version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rowCount } = await client.query("SELECT 1 FROM qshift_migrations WHERE version = 1");
    if (!rowCount) {
      await applySchema(client);
      await client.query("INSERT INTO qshift_migrations (version) VALUES (1)");
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
