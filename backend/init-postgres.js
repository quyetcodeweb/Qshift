import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { runMigrations } from "./src/utils/migrate.js";
import pool from "./src/config/db.js";

try {
  await runMigrations();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
    const { rowCount } = await client.query("SELECT 1 FROM users WHERE role = 'ADMIN' LIMIT 1");
    if (!rowCount) {
      const username = process.env.ADMIN_USERNAME || "admin";
      const password = process.env.ADMIN_PASSWORD || randomBytes(24).toString("base64url");
      await client.query("INSERT INTO users (username, password, role) VALUES ($1,$2,'ADMIN')",
        [username, await bcrypt.hash(password, 12)]);
      if (!process.env.ADMIN_PASSWORD) {
        await writeFile(new URL("./.admin.env", import.meta.url),
          `ADMIN_USERNAME=${username}
ADMIN_PASSWORD=${password}
`, { flag: "wx", mode: 0o600 });
      }
    }
    await client.query("COMMIT");
    console.log(rowCount ? "Administrator already exists." : "Administrator created.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
