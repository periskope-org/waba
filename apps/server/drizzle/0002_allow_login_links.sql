ALTER TABLE "login_codes" DROP CONSTRAINT "login_codes_purpose_check";--> statement-breakpoint
ALTER TABLE "sessions" DROP CONSTRAINT "sessions_via_check";--> statement-breakpoint
ALTER TABLE "login_codes" ADD CONSTRAINT "login_codes_purpose_check" CHECK (purpose IN ('signup', 'login', 'link'));--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_via_check" CHECK (via IN ('email', 'google', 'link'));