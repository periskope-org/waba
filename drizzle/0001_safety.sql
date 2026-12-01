CREATE TABLE "invites" (
	"id" text PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"note" text,
	"used_by_account_id" text,
	"used_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invites_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "system_flags" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "restrictions" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "business_initiated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "contacts_optout_idx" ON "contacts" USING btree ("account_id","opted_out_at");--> statement-breakpoint
CREATE INDEX "messages_account_time_idx" ON "messages" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "templates_account_time_idx" ON "templates" USING btree ("account_id","created_at");