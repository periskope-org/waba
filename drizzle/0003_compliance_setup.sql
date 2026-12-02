CREATE TABLE "suppressions" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"wa_id" text NOT NULL,
	"scope" text NOT NULL,
	"reason" text NOT NULL,
	"source" text NOT NULL,
	"created_by" text NOT NULL,
	"lifted_at" timestamp with time zone,
	"lifted_by" text,
	"lifted_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "setup" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "suppressions" ADD CONSTRAINT "suppressions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "suppressions_unique" ON "suppressions" USING btree ("account_id","wa_id");--> statement-breakpoint
CREATE INDEX "suppressions_account_time_idx" ON "suppressions" USING btree ("account_id","created_at");--> statement-breakpoint
INSERT INTO "suppressions" ("id","account_id","wa_id","scope","reason","source","created_by","created_at","updated_at")
SELECT DISTINCT ON ("account_id","wa_id") 'sup_' || "id","account_id","wa_id",'marketing','opted_out','opted out before the do-not-contact list existed','system',"opted_out_at","opted_out_at"
FROM "contacts" WHERE "opted_out_at" IS NOT NULL ORDER BY "account_id","wa_id","opted_out_at" DESC
ON CONFLICT DO NOTHING;
