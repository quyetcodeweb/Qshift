import { createPostgresPool } from "./src/config/postgres.js";

const pool = createPostgresPool();
try {
  const result = await pool.query("SELECT current_database() AS database_name");
  console.log(`PostgreSQL connection succeeded: ${result.rows[0].database_name}`);
} catch (error) {
  console.error("PostgreSQL connection failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
