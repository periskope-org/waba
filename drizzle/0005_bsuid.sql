ALTER TABLE "contacts" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "suppressions" ADD COLUMN "user_id" text;--> statement-breakpoint
CREATE INDEX "contacts_user_idx" ON "contacts" USING btree ("account_id","user_id");--> statement-breakpoint
CREATE INDEX "suppressions_user_idx" ON "suppressions" USING btree ("account_id","user_id");