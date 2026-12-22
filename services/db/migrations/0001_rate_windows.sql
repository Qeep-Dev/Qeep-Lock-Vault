CREATE TABLE "api_rate_window" (
	"client" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"hits" integer NOT NULL,
	CONSTRAINT "api_rate_window_client_window_start_pk" PRIMARY KEY("client","window_start")
);
--> statement-breakpoint
CREATE INDEX "api_rate_window_start_idx" ON "api_rate_window" USING btree ("window_start");