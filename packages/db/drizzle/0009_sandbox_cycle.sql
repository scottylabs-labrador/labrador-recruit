CREATE TYPE "public"."sandbox_role" AS ENUM('committee_director', 'question_editor', 'reviewer', 'applicant');--> statement-breakpoint
CREATE TABLE "sandbox_view_as" (
	"user_id" text PRIMARY KEY NOT NULL,
	"role" "sandbox_role" NOT NULL,
	"team_id" uuid,
	"team_is_sandbox" boolean DEFAULT true NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sandbox_view_as_sandbox_ck" CHECK ("sandbox_view_as"."team_is_sandbox"),
	CONSTRAINT "sandbox_view_as_team_ck" CHECK (("sandbox_view_as"."role" = 'applicant') = ("sandbox_view_as"."team_id" IS NULL))
);--> statement-breakpoint
ALTER TABLE "recruitment_cycle" ADD COLUMN "is_sandbox" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitment_cycle" ADD COLUMN "clock_offset_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitment_opening" ADD COLUMN "is_sandbox" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "is_sandbox" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Moved above the foreign keys that reference them; drizzle-kit writes them last.
ALTER TABLE "recruitment_cycle" ADD CONSTRAINT "recruitment_cycle_id_sandbox_key" UNIQUE("id","is_sandbox");--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_id_sandbox_key" UNIQUE("id","is_sandbox");--> statement-breakpoint
ALTER TABLE "sandbox_view_as" ADD CONSTRAINT "sandbox_view_as_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sandbox_view_as" ADD CONSTRAINT "sandbox_view_as_team_fk" FOREIGN KEY ("team_id","team_is_sandbox") REFERENCES "public"."team"("id","is_sandbox") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_opening" ADD CONSTRAINT "recruitment_opening_cycle_sandbox_fk" FOREIGN KEY ("cycle_id","is_sandbox") REFERENCES "public"."recruitment_cycle"("id","is_sandbox") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_opening" ADD CONSTRAINT "recruitment_opening_team_sandbox_fk" FOREIGN KEY ("team_id","is_sandbox") REFERENCES "public"."team"("id","is_sandbox") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recruitment_cycle_one_sandbox_key" ON "recruitment_cycle" USING btree ("is_sandbox") WHERE "recruitment_cycle"."is_sandbox";--> statement-breakpoint
ALTER TABLE "recruitment_cycle" ADD CONSTRAINT "recruitment_cycle_clock_ck" CHECK ("recruitment_cycle"."is_sandbox" OR "recruitment_cycle"."clock_offset_seconds" = 0);--> statement-breakpoint
-- The flag never changes. A real cycle that became a test would turn its
-- applicants into test data (ADR 0014).
CREATE FUNCTION "refuse_sandbox_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'is_sandbox cannot change on %', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "recruitment_cycle_sandbox_fixed" BEFORE UPDATE ON "recruitment_cycle" FOR EACH ROW WHEN (OLD."is_sandbox" IS DISTINCT FROM NEW."is_sandbox") EXECUTE FUNCTION "refuse_sandbox_change"();--> statement-breakpoint
CREATE TRIGGER "team_sandbox_fixed" BEFORE UPDATE ON "team" FOR EACH ROW WHEN (OLD."is_sandbox" IS DISTINCT FROM NEW."is_sandbox") EXECUTE FUNCTION "refuse_sandbox_change"();--> statement-breakpoint
CREATE TRIGGER "recruitment_opening_sandbox_fixed" BEFORE UPDATE ON "recruitment_opening" FOR EACH ROW WHEN (OLD."is_sandbox" IS DISTINCT FROM NEW."is_sandbox") EXECUTE FUNCTION "refuse_sandbox_change"();
