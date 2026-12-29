import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth.ts";
import { cycleStatus, openingStatus } from "./enums.ts";
import { team } from "./org.ts";

/**
 * One recruitment round: `Fall 2026`, `Spring 2027`.
 *
 * The unit of historical isolation. Every opening, form, application, review and
 * decision belongs to exactly one cycle, so a past season stays inspectable and
 * cannot be mutated by anything happening in the current one.
 */
export const recruitmentCycle = pgTable(
  "recruitment_cycle",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    status: cycleStatus("status").notNull().default("draft"),

    /**
     * The IANA zone this cycle's deadlines are *expressed* in.
     *
     * For display, and for interpreting a date a director types — "closes on 15
     * February at midnight" means midnight in Pittsburgh, not in UTC. It is
     * **not** what comparisons use: `opens_at` and `closes_at` are
     * `timestamptz`, so they carry an unambiguous instant and are compared
     * directly against the server clock.
     *
     * Those two jobs are genuinely different, and conflating them is how a
     * deadline ends up five hours out twice a year.
     */
    timeZone: text("time_zone").notNull().default("America/New_York"),

    opensAt: timestamp("opens_at", { withTimezone: true }),
    closesAt: timestamp("closes_at", { withTimezone: true }),

    /** Null means an applicant may apply to as many committees as they like. */
    maxCommitteesPerApplicant: integer("max_committees_per_applicant"),

    /** Whether an applicant must rank the committees they apply to. */
    requirePreferenceRanking: boolean("require_preference_ranking").notNull().default(false),

    reviewOpensAt: timestamp("review_opens_at", { withTimezone: true }),
    reviewClosesAt: timestamp("review_closes_at", { withTimezone: true }),

    /**
     * Set by the release action, and the only thing that makes a decision
     * visible to an applicant.
     *
     * Preparing a decision notifies nobody. Release is a separate, explicit,
     * audited organization-level act.
     */
    decisionsReleasedAt: timestamp("decisions_released_at", { withTimezone: true }),

    /**
     * The test cycle, which holds fictional applicants only. See ADR 0014.
     *
     * Never changes: a trigger refuses it. A real cycle that became a test would
     * turn its applicants into test data.
     */
    isSandbox: boolean("is_sandbox").notNull().default(false),

    /**
     * How far the test cycle's clock is from the real one. Always zero on a real
     * cycle, which the check below enforces.
     */
    clockOffsetSeconds: integer("clock_offset_seconds").notNull().default(0),

    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("recruitment_cycle_slug_key").on(table.slug),

    // The parent key that ties an opening's flag to its cycle's.
    unique("recruitment_cycle_id_sandbox_key").on(table.id, table.isSandbox),
    uniqueIndex("recruitment_cycle_one_sandbox_key")
      .on(table.isSandbox)
      .where(sql`${table.isSandbox}`),
    check("recruitment_cycle_clock_ck", sql`${table.isSandbox} OR ${table.clockOffsetSeconds} = 0`),

    // A window that closes before it opens is never what somebody meant, and
    // the symptom downstream is a cycle nobody can apply to for reasons that
    // look like a permissions bug.
    check(
      "recruitment_cycle_window_ck",
      sql`${table.opensAt} IS NULL OR ${table.closesAt} IS NULL OR ${table.closesAt} > ${table.opensAt}`,
    ),
    check(
      "recruitment_cycle_review_window_ck",
      sql`${table.reviewOpensAt} IS NULL OR ${table.reviewClosesAt} IS NULL OR ${table.reviewClosesAt} > ${table.reviewOpensAt}`,
    ),
    check(
      "recruitment_cycle_max_committees_ck",
      sql`${table.maxCommitteesPerApplicant} IS NULL OR ${table.maxCommitteesPerApplicant} > 0`,
    ),
  ],
);

/**
 * One committee's participation in one cycle.
 *
 * This is the join that makes multi-tenancy work: almost every scoped query
 * reaches a team through here, which is what lets one compiled predicate narrow
 * applicant data to the committees the caller holds a grant for.
 */
export const recruitmentOpening = pgTable(
  "recruitment_opening",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => recruitmentCycle.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),

    /**
     * Independent of the cycle's status, and starting closed.
     *
     * A cycle may be open while this committee's form is unpublished. An opening
     * accepts submissions only when the cycle *and* the opening both say so.
     */
    status: openingStatus("status").notNull().default("draft"),

    /** Narrower window than the cycle's, when a committee wants one. */
    opensAt: timestamp("opens_at", { withTimezone: true }),
    closesAt: timestamp("closes_at", { withTimezone: true }),

    /** Cap on accepted applications. Null means uncapped. */
    applicationLimit: integer("application_limit"),

    /** Target number of members to admit. Null means no target. */
    capacity: integer("capacity"),

    /** Submitted reads required per application. Null uses the default. Zero disables the target. */
    minimumReviews: integer("minimum_reviews"),

    /**
     * How the committee's director matches reviewers to applications.
     *
     * A `MatchingPolicy` from `@recruit/common`, validated before it is written.
     * Null means nobody has set one. It names reviewers and says nothing about
     * any applicant. See ADR 0012.
     */
    matchingPolicyJson: jsonb("matching_policy_json"),

    /** A copy of both the cycle's flag and the team's, which the keys below hold equal. */
    isSandbox: boolean("is_sandbox").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("recruitment_opening_cycle_team_key").on(table.cycleId, table.teamId),

    /*
     * The parent key for `application`'s composite foreign key.
     *
     * `id` is already the primary key, so this is trivially satisfied - it
     * exists so that `application (opening_id, team_id)` can reference
     * `(id, team_id)` and a mismatched pair becomes a row Postgres refuses
     * rather than a bug to be found in review. See ADR 0006.
     *
     * `unique()` the **constraint**, not `uniqueIndex()`: drizzle emits
     * constraints inline in `CREATE TABLE` but every foreign key before any
     * index, so an index here fails at migration time. This trap has already
     * cost two rounds on `answer` and `review`.
     */
    unique("recruitment_opening_id_team_key").on(table.id, table.teamId),

    /*
     * The test cycle recruits for test teams only, and a real cycle for real
     * ones. Everything an applicant writes reaches its team through an opening,
     * so these two keys are what keeps real applications out of the test cycle.
     */
    foreignKey({
      name: "recruitment_opening_cycle_sandbox_fk",
      columns: [table.cycleId, table.isSandbox],
      foreignColumns: [recruitmentCycle.id, recruitmentCycle.isSandbox],
    }).onDelete("cascade"),
    foreignKey({
      name: "recruitment_opening_team_sandbox_fk",
      columns: [table.teamId, table.isSandbox],
      foreignColumns: [team.id, team.isSandbox],
    }).onDelete("cascade"),
    index("recruitment_opening_cycleId_idx").on(table.cycleId),
    index("recruitment_opening_teamId_idx").on(table.teamId),
    check(
      "recruitment_opening_window_ck",
      sql`${table.opensAt} IS NULL OR ${table.closesAt} IS NULL OR ${table.closesAt} > ${table.opensAt}`,
    ),
    check(
      "recruitment_opening_limits_ck",
      sql`(${table.applicationLimit} IS NULL OR ${table.applicationLimit} > 0)
          AND (${table.capacity} IS NULL OR ${table.capacity} > 0)
          AND (${table.minimumReviews} IS NULL OR ${table.minimumReviews} >= 0)`,
    ),
    check(
      "recruitment_opening_matching_policy_ck",
      sql`${table.matchingPolicyJson} IS NULL OR jsonb_typeof(${table.matchingPolicyJson}) = 'object'`,
    ),
  ],
);

export const recruitmentCycleRelations = relations(recruitmentCycle, ({ one, many }) => ({
  createdByUser: one(user, {
    fields: [recruitmentCycle.createdBy],
    references: [user.id],
  }),
  openings: many(recruitmentOpening),
}));

export const recruitmentOpeningRelations = relations(recruitmentOpening, ({ one }) => ({
  cycle: one(recruitmentCycle, {
    fields: [recruitmentOpening.cycleId],
    references: [recruitmentCycle.id],
  }),
  team: one(team, { fields: [recruitmentOpening.teamId], references: [team.id] }),
}));
