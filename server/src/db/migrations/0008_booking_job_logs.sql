ALTER TABLE "booking_jobs" ADD COLUMN "last_error_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_jobs" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_jobs" ADD COLUMN "logs" jsonb;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "booking_jobs_batch_idx" ON "booking_jobs" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_user_status_idx" ON "orders" USING btree ("user_id","status");
