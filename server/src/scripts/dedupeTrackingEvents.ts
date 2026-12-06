import dotenv from "dotenv";
import { sql } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import logger from "../config/logger.js";

dotenv.config();

/**
 * One-off cleanup for tracking events duplicated by the 3-hourly tracking
 * poller before the dedup guard landed in webhookProcessor.logTrackingEvent().
 *
 * A "duplicate" is another row for the same order with the same courier scan:
 *   (order_id, status_text, coalesce(event_timestamp, created_at at scan level))
 * We keep the OLDEST row of each group (earliest created_at) — that's the one
 * logged when the scan first arrived — and delete the rest.
 *
 * Usage:
 *   tsx src/scripts/dedupeTrackingEvents.ts          # dry run, prints counts
 *   tsx src/scripts/dedupeTrackingEvents.ts --apply  # actually delete
 */
const APPLY = process.argv.includes("--apply");

async function main() {
  await connectDB();
  logger.info("Connected to Postgres");

  // Rows that are not the earliest of their (order, status, event timestamp) group.
  // event_timestamp NULL groups fall back to status_code so we don't collapse
  // distinct scans that simply lack a courier timestamp.
  const dupeSelect = sql`
    SELECT id FROM (
      SELECT id,
             ROW_NUMBER() OVER (
               PARTITION BY order_id,
                            status_text,
                            COALESCE(event_timestamp::text, 'nots:' || status_code)
               ORDER BY created_at ASC, id ASC
             ) AS rn
      FROM tracking_events
    ) ranked
    WHERE rn > 1
  `;

  const { rows: countRows } = await db.execute<{ count: string }>(
    sql`SELECT COUNT(*)::text AS count FROM (${dupeSelect}) d`,
  );
  const total = Number(countRows[0]?.count ?? 0);

  console.log(`\nDuplicate tracking events found: ${total}`);

  if (total === 0) {
    console.log("Nothing to clean up.");
    await disconnectDB();
    return;
  }

  const { rows: sample } = await db.execute<{
    awb: string;
    status_text: string;
    source: string;
    copies: string;
  }>(sql`
    SELECT awb, status_text, source, COUNT(*)::text AS copies
    FROM tracking_events
    WHERE id IN (${dupeSelect})
    GROUP BY awb, status_text, source
    ORDER BY COUNT(*) DESC
    LIMIT 20
  `);

  console.log("\nTop offenders (extra copies beyond the original):");
  for (const r of sample) {
    console.log(`  ${r.awb}  "${r.status_text}"  [${r.source}]  x${r.copies}`);
  }

  if (!APPLY) {
    console.log("\nDry run — re-run with --apply to delete these rows.");
    await disconnectDB();
    return;
  }

  await db.execute(sql`DELETE FROM tracking_events WHERE id IN (${dupeSelect})`);
  logger.info(`Deleted ${total} duplicate tracking event(s)`);
  console.log(`\nDeleted ${total} duplicate tracking event(s).`);

  await disconnectDB();
}

main().catch(async (err) => {
  logger.error(`dedupeTrackingEvents failed: ${(err as Error).message}`);
  console.error(err);
  await disconnectDB();
  process.exit(1);
});
