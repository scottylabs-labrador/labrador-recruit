ALTER TYPE "public"."grant_role" ADD VALUE 'developer';--> statement-breakpoint
ALTER TABLE "permission_grant" ADD CONSTRAINT "permission_grant_developer_ck" CHECK ("permission_grant"."role"::text <> 'developer' OR (
        "permission_grant"."scope" = 'organization'
        AND "permission_grant"."cycle_id" IS NULL
        AND "permission_grant"."expires_at" IS NOT NULL
        AND "permission_grant"."expires_at" > "permission_grant"."created_at"
        AND "permission_grant"."expires_at" <= "permission_grant"."created_at" + interval '4392 hours'
      ));