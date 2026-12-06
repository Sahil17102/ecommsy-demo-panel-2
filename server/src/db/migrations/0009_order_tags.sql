ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_user_courier_idx" ON "orders" USING btree ("user_id","courier_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_tags_idx" ON "orders" USING gin ("tags");
