import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import logger from "./logger.js";
import * as schema from "../db/schema.js";

const { Pool } = pg;

let pool: pg.Pool | null = null;
export let db: ReturnType<typeof drizzle<typeof schema>>;

export async function connectDB(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not defined");

  // node-postgres doesn't honour `sslmode` in the URL, so strip it and decide
  // SSL explicitly. Managed hosts (e.g. Render external) require TLS but present
  // a chain Node can't verify, so we relax verification. Internal hosts / local
  // Postgres connect without SSL. Override with PGSSL=true|false if needed.
  const cleanUrl = url.replace(/([?&])sslmode=[^&]*/g, "$1").replace(/[?&]$/, "");
  const wantsSsl =
    process.env.PGSSL === "true" ||
    (process.env.PGSSL !== "false" &&
      (/sslmode=require|sslmode=verify/.test(url) || /\.render\.com/.test(url)));
  pool = new Pool({
    connectionString: cleanUrl,
    max: 10,
    ssl: wantsSsl ? { rejectUnauthorized: false } : false,
  });
  await pool.query("SELECT 1");
  db = drizzle(pool, { schema });
  logger.info("Postgres connected");
}

export async function disconnectDB(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
