CREATE TABLE "shopify_connections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "shop_domain" text NOT NULL,
  "shop_name" text,
  "access_token_encrypted" text NOT NULL,
  "api_secret_encrypted" text NOT NULL,
  "token_last_4" varchar(4) NOT NULL,
  "scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "webhook_ids" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "last_sync_at" timestamp with time zone,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "shopify_connections_user_uq" ON "shopify_connections" USING btree ("user_id");
CREATE UNIQUE INDEX "shopify_connections_domain_uq" ON "shopify_connections" USING btree ("shop_domain");

CREATE TABLE "shopify_order_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "connection_id" uuid NOT NULL REFERENCES "shopify_connections"("id") ON DELETE cascade,
  "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
  "shopify_order_gid" text NOT NULL,
  "shopify_fulfillment_gid" text,
  "last_pushed_awb" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "shopify_order_links_order_uq" ON "shopify_order_links" USING btree ("order_id");
CREATE UNIQUE INDEX "shopify_order_links_external_uq" ON "shopify_order_links" USING btree ("connection_id", "shopify_order_gid");
