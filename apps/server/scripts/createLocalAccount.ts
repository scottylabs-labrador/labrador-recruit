/**
 * Local development only: create a password account so you can sign in
 * without Keycloak (PASSWORD_SIGN_IN=auto and AUTH_CLIENT_ID=not-yet-registered).
 *
 *   bunx dotenv -e .env.local -- bun run apps/server/scripts/createLocalAccount.ts <andrewId> <password> [--admin]
 */
import process from "node:process";

import { createDb } from "@recruit/db";
import { hashPassword } from "better-auth/crypto";

const [andrewId, password] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const admin = process.argv.includes("--admin");
const databaseUrl = process.env["DATABASE_URL"];

if (!andrewId || !password || password.length < 12) {
  console.error("usage: createLocalAccount.ts <andrewId> <password, 12+ chars> [--admin]");
  process.exit(1);
}
if (
  !databaseUrl ||
  /\b(prod|production)\b/.test(databaseUrl) ||
  !/localhost|127\.0\.0\.1/.test(databaseUrl)
) {
  console.error("Refusing: DATABASE_URL must point at a local database.");
  process.exit(1);
}

const db = createDb(databaseUrl);
const now = new Date();
const hash = await hashPassword(password);
await db.$client.query(
  `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
    values ($1, $1, $2, true, $3, $4, $4)
    on conflict (id) do update set role = excluded.role`,
  [andrewId, `${andrewId}@andrew.cmu.edu`, admin ? "admin" : "user", now],
);
await db.$client.query(`delete from account where user_id = $1 and provider_id = 'credential'`, [
  andrewId,
]);
await db.$client.query(
  `insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
    values ($1, $2, 'credential', $2, $3, $4, $4)`,
  [`${andrewId}-credential`, andrewId, hash, now],
);
console.log(
  `Created ${andrewId}${admin ? " (global admin)" : ""}. Sign in at http://localhost:3000 with that Andrew ID and password.`,
);
await db.$client.end();
