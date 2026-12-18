CREATE TABLE "ranking_snapshot" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "opening_id" uuid NOT NULL,
  "saved_by" text NOT NULL,
  "saved_at" timestamp with time zone DEFAULT now() NOT NULL,
  "required_reads" integer NOT NULL,
  "rows" jsonb NOT NULL,
  CONSTRAINT "ranking_snapshot_required_reads_ck" CHECK ("ranking_snapshot"."required_reads" >= 0),
  CONSTRAINT "ranking_snapshot_rows_ck" CHECK (jsonb_typeof("ranking_snapshot"."rows") = 'array')
);
--> statement-breakpoint
ALTER TABLE "recruitment_opening" DROP CONSTRAINT "recruitment_opening_limits_ck";--> statement-breakpoint
ALTER TABLE "ranking_snapshot" ADD CONSTRAINT "ranking_snapshot_opening_id_recruitment_opening_id_fk" FOREIGN KEY ("opening_id") REFERENCES "public"."recruitment_opening"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_snapshot" ADD CONSTRAINT "ranking_snapshot_saved_by_user_id_fk" FOREIGN KEY ("saved_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ranking_snapshot_opening_saved_idx" ON "ranking_snapshot" USING btree ("opening_id","saved_at");--> statement-breakpoint
ALTER TABLE "recruitment_opening" ADD CONSTRAINT "recruitment_opening_limits_ck" CHECK (("recruitment_opening"."application_limit" IS NULL OR "recruitment_opening"."application_limit" > 0)
          AND ("recruitment_opening"."capacity" IS NULL OR "recruitment_opening"."capacity" > 0)
          AND ("recruitment_opening"."minimum_reviews" IS NULL OR "recruitment_opening"."minimum_reviews" >= 0));
