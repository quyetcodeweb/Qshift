import dotenv from "dotenv";
import pg from "pg";

import { fileURLToPath } from "node:url";

dotenv.config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });

// Preserve calendar dates and Vietnam wall times independently of the host timezone.
pg.types.setTypeParser(pg.types.builtins.DATE, value => value);
pg.types.setTypeParser(pg.types.builtins.TIMESTAMP, value => value);
pg.types.setTypeParser(pg.types.builtins.INT8, value => {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
});

export function createPostgresPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const url = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must be a PostgreSQL connection string");
  }
  // Neon supplies sslmode=require; explicitly retain certificate verification
  // across future pg driver releases rather than relying on its current alias.
  if (url.hostname.endsWith(".neon.tech") || url.searchParams.get("sslmode") === "require") {
    url.searchParams.set("sslmode", "verify-full");
  }
  return new pg.Pool({
    connectionString: url.toString(),
    enableChannelBinding: true,
    max: Number(process.env.DB_CONNECTION_LIMIT || 3),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 30000,
  });
}
