-- Team scope on the review tables, completing ADR 0006 for `rubric`,
-- `review_assignment` and `review`. Their rules read `team_id` (and, for
-- `review`, `application_id` and `reviewer_id`), and a CASL condition compiles
-- against one table's columns — so until this runs, `drizzleWhere` throws
-- "Unknown column in permission condition" for every one of them.
--
-- Hand-ordered. `drizzle-kit generate` made both of 0001's mistakes again:
-- every column `NOT NULL` with no backfill, which fails on a table with rows,
-- and both composite foreign keys emitted before the unique constraints they
-- reference, which Postgres refuses. `test/migrations.test.ts` runs this over
-- rows written in the 0001 shape.
--
-- The pattern for each table: parent key, nullable column, backfill from the
-- parent, NOT NULL, swap the single-column reference for the composite one.

--> The parent key `review_assignment` will point at. `id` is the primary key,
--> so this is trivially satisfied; it exists so the pair can be referenced.
ALTER TABLE "application" ADD CONSTRAINT "application_id_team_key" UNIQUE("id","team_id");--> statement-breakpoint

--> rubric: team from its opening. The parent key
--> `recruitment_opening_id_team_key` already exists, from 0001.
ALTER TABLE "rubric" ADD COLUMN "team_id" uuid;--> statement-breakpoint
UPDATE "rubric" SET "team_id" = "recruitment_opening"."team_id"
FROM "recruitment_opening"
WHERE "recruitment_opening"."id" = "rubric"."opening_id";--> statement-breakpoint
ALTER TABLE "rubric" ALTER COLUMN "team_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "rubric" DROP CONSTRAINT "rubric_opening_id_recruitment_opening_id_fk";--> statement-breakpoint
ALTER TABLE "rubric" ADD CONSTRAINT "rubric_opening_team_fk" FOREIGN KEY ("opening_id","team_id") REFERENCES "public"."recruitment_opening"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rubric_teamId_idx" ON "rubric" USING btree ("team_id");--> statement-breakpoint

--> review_assignment: team from its application, which 0001 already ties to
--> its opening — so the guarantee chains all the way to `recruitment_opening`.
ALTER TABLE "review_assignment" ADD COLUMN "team_id" uuid;--> statement-breakpoint
UPDATE "review_assignment" SET "team_id" = "application"."team_id"
FROM "application"
WHERE "application"."id" = "review_assignment"."application_id";--> statement-breakpoint
ALTER TABLE "review_assignment" ALTER COLUMN "team_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "review_assignment" DROP CONSTRAINT "review_assignment_application_id_application_id_fk";--> statement-breakpoint
ALTER TABLE "review_assignment" ADD CONSTRAINT "review_assignment_application_team_fk" FOREIGN KEY ("application_id","team_id") REFERENCES "public"."application"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

--> The parent key `review` will point at. Only now: it names `team_id`.
ALTER TABLE "review_assignment" ADD CONSTRAINT "review_assignment_scope_key" UNIQUE("id","application_id","reviewer_id","team_id");--> statement-breakpoint
CREATE INDEX "review_assignment_teamId_idx" ON "review_assignment" USING btree ("team_id");--> statement-breakpoint

--> review: all three copies from its assignment, in one pass.
ALTER TABLE "review" ADD COLUMN "application_id" uuid;--> statement-breakpoint
ALTER TABLE "review" ADD COLUMN "reviewer_id" text;--> statement-breakpoint
ALTER TABLE "review" ADD COLUMN "team_id" uuid;--> statement-breakpoint
UPDATE "review"
SET "application_id" = "review_assignment"."application_id",
    "reviewer_id" = "review_assignment"."reviewer_id",
    "team_id" = "review_assignment"."team_id"
FROM "review_assignment"
WHERE "review_assignment"."id" = "review"."assignment_id";--> statement-breakpoint
ALTER TABLE "review" ALTER COLUMN "application_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "review" ALTER COLUMN "reviewer_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "review" ALTER COLUMN "team_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "review" DROP CONSTRAINT "review_assignment_id_review_assignment_id_fk";--> statement-breakpoint
ALTER TABLE "review" ADD CONSTRAINT "review_assignment_scope_fk" FOREIGN KEY ("assignment_id","application_id","reviewer_id","team_id") REFERENCES "public"."review_assignment"("id","application_id","reviewer_id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_teamId_idx" ON "review" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "review_reviewerId_idx" ON "review" USING btree ("reviewer_id");--> statement-breakpoint
CREATE INDEX "review_applicationId_idx" ON "review" USING btree ("application_id");
