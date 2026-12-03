CREATE TABLE "incidents" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"impact" text NOT NULL,
	"status" text NOT NULL,
	"components" text[] NOT NULL,
	"updates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incidents_impact_check" CHECK (impact IN ('minor', 'major', 'maintenance')),
	CONSTRAINT "incidents_status_check" CHECK (status IN ('investigating', 'identified', 'monitoring', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "status_components" (
	"component" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"latency_ms" integer,
	"detail" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "status_components_component_check" CHECK (component IN ('api', 'webhooks', 'console')),
	CONSTRAINT "status_components_state_check" CHECK (state IN ('operational', 'degraded', 'down'))
);
--> statement-breakpoint
CREATE TABLE "status_days" (
	"component" text NOT NULL,
	"day" text NOT NULL,
	"checks" integer DEFAULT 0 NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"degraded" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "status_days_pkey" PRIMARY KEY("component","day"),
	CONSTRAINT "status_days_component_check" CHECK (component IN ('api', 'webhooks', 'console'))
);
--> statement-breakpoint
CREATE INDEX "incidents_started_idx" ON "incidents" USING btree ("started_at");