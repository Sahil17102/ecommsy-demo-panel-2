CREATE TABLE "cod_settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"mode" varchar(24) NOT NULL,
	"remittance_count" integer NOT NULL,
	"total_remittance" numeric(14, 2) NOT NULL,
	"credit_adjusted" numeric(14, 2) DEFAULT '0' NOT NULL,
	"bank_payout" numeric(14, 2) DEFAULT '0' NOT NULL,
	"utr_number" text,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prepaid_credit_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"credit_limit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"used_credit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"due_date" timestamp with time zone,
	"statement_frequency" varchar(16) DEFAULT 'monthly' NOT NULL,
	"statement_day" integer DEFAULT 1 NOT NULL,
	"usage_alert_percent" integer DEFAULT 80 NOT NULL,
	"allowed_settlement_modes" jsonb DEFAULT '["cod_adjustment","manual_payout"]'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"assigned_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prepaid_credit_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"type" varchar(24) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"used_credit_after" numeric(14, 2) NOT NULL,
	"reference" text,
	"notes" text,
	"metadata" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cod_remittances" ADD COLUMN "settlement_id" uuid;
--> statement-breakpoint
ALTER TABLE "cod_remittances" ADD COLUMN "credit_adjusted_amount" numeric(12, 2) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "cod_remittances" ADD COLUMN "bank_payout_amount" numeric(12, 2) DEFAULT '0' NOT NULL;
--> statement-breakpoint
ALTER TABLE "cod_settlements" ADD CONSTRAINT "cod_settlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "cod_settlements" ADD CONSTRAINT "cod_settlements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prepaid_credit_accounts" ADD CONSTRAINT "prepaid_credit_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prepaid_credit_accounts" ADD CONSTRAINT "prepaid_credit_accounts_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prepaid_credit_transactions" ADD CONSTRAINT "prepaid_credit_transactions_account_id_prepaid_credit_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."prepaid_credit_accounts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prepaid_credit_transactions" ADD CONSTRAINT "prepaid_credit_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prepaid_credit_transactions" ADD CONSTRAINT "prepaid_credit_transactions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "cod_settlements_user_created_idx" ON "cod_settlements" USING btree ("user_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "prepaid_credit_accounts_user_uq" ON "prepaid_credit_accounts" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "prepaid_credit_accounts_active_idx" ON "prepaid_credit_accounts" USING btree ("is_active");
--> statement-breakpoint
CREATE INDEX "prepaid_credit_tx_account_created_idx" ON "prepaid_credit_transactions" USING btree ("account_id","created_at");
--> statement-breakpoint
CREATE INDEX "prepaid_credit_tx_reference_idx" ON "prepaid_credit_transactions" USING btree ("reference");
