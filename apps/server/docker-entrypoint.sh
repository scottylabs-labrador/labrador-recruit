#!/bin/sh
# Apply pending migrations, then start the server.
#
# Migrations run from the deployment rather than from whoever is deploying:
# a laptop behind a firewall that blocks outbound Postgres will let
# `drizzle-kit migrate` exit 0 having done nothing, and the first request
# then 500s against a schema that was never updated.
#
# `set -e` is what makes this safe. If the migration fails the container dies
# and Railway keeps the previous deployment serving, which is the right
# outcome: no traffic reaches a half-migrated database.
set -e

# v2 starts a new migration history. Refuse a legacy database before any DDL.
bun -e '
  const { Client } = require("pg");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const result = await client.query("SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name IN ($2, $3)) AS legacy", ["public", "applicant", "committee_candidacy"]);
    if (result.rows[0].legacy) throw new Error("Legacy Recruit database detected. Provision a separate v2 database.");
  } finally {
    await client.end();
  }
'
echo "[entrypoint] applying database migrations"
bunx drizzle-kit migrate
echo "[entrypoint] migrations applied, starting server"

exec bun --preload ./src/instrument.ts dist/server.js
