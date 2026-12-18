CREATE TABLE "director_default" (
  "team_id" uuid PRIMARY KEY NOT NULL,
  "andrew_id" text NOT NULL,
  CONSTRAINT "director_default_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade
);
