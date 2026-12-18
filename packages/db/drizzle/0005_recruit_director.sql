CREATE TABLE "recruit_director" (
  "office" text PRIMARY KEY NOT NULL,
  "andrew_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "review_assignment" ADD COLUMN "board_only" boolean DEFAULT false NOT NULL;
