import { createPostgresPool } from "./postgres.js";

const pool = createPostgresPool();
pool.on("error", error => console.error("[db] Idle connection lost", error.code));
export default pool;
