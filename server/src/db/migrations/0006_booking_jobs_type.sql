DROP INDEX "booking_jobs_order_uq";--> statement-breakpoint
ALTER TABLE "booking_jobs" ADD COLUMN "type" varchar(16) DEFAULT 'book' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_jobs_order_type_uq" ON "booking_jobs" USING btree ("order_id","type");