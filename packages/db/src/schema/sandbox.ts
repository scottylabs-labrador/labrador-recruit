import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth.ts";
import { sandboxRole } from "./enums.ts";
import { team } from "./org.ts";

/**
 * The role a developer is seeing the test cycle as. See ADR 0014.
 *
 * One row per developer, read on every request and never sent by the browser.
 * It replaces their grants rather than adding to them, and only while their
 * developer access is live.
 */
export const sandboxViewAs = pgTable(
  "sandbox_view_as",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    role: sandboxRole("role").notNull(),

    /** Null for an applicant, who belongs to no committee. */
    teamId: uuid("team_id"),

    /** Always true. It is here so the key below can only reach a test team. */
    teamIsSandbox: boolean("team_is_sandbox").notNull().default(true),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: "sandbox_view_as_team_fk",
      columns: [table.teamId, table.teamIsSandbox],
      foreignColumns: [team.id, team.isSandbox],
    }).onDelete("cascade"),
    check("sandbox_view_as_sandbox_ck", sql`${table.teamIsSandbox}`),
    check(
      "sandbox_view_as_team_ck",
      sql`(${table.role} = 'applicant') = (${table.teamId} IS NULL)`,
    ),
  ],
);
