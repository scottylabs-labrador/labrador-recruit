import type { AppAbility } from "@recruit/access-control";
import { drizzleWhere, EXEC_SECTION, forSubject, NotPermittedError } from "@recruit/access-control";
import { isLegalCycleTransition, type CycleStatus } from "@recruit/common";
import {
  auditEvent,
  directorDefault,
  leadership,
  recruitDirector,
  form,
  formVersion,
  recruitmentCycle,
  recruitmentOpening,
  rubric,
  rubricCriterion,
  team,
} from "@recruit/db/schema";
import { and, asc, desc, eq, type SQL } from "drizzle-orm";
import { parse } from "yaml";
import { z } from "zod";

import { assertCan } from "../lib/authorize.ts";
import { assertCycleWritable } from "../lib/cycleWrites.ts";
import { db } from "../lib/db.ts";
import { directorOffice } from "../lib/leadershipAccess.ts";
import { cycleNow } from "../lib/sandbox.ts";
import {
  ConflictError,
  InternalServerError,
  NotFoundError,
  ValidationFailedError,
} from "../middlewares/errorHandler.ts";
import { validateReadTarget } from "./rankingService.ts";

export interface CreateCycleInput {
  slug: string;
  name: string;
  description?: string | null;
  timeZone?: string;
  opensAt?: string | null;
  closesAt?: string | null;
  maxCommitteesPerApplicant?: number | null;
  requirePreferenceRanking?: boolean;
}

export interface Leader {
  section: string;
  position: string;
  name: string;
  andrewId: string;
}

export interface CreateTeamInput {
  slug: string;
  name: string;
  description?: string | null;
  parentTeamId?: string | null;
}

export interface CreateOpeningInput {
  teamId: string;
  opensAt?: string | null;
  closesAt?: string | null;
  applicationLimit?: number | null;
  capacity?: number | null;
  minimumReviews?: number | null;
}

export interface CycleTransitionInput {
  status: CycleStatus;
}

export interface OpeningTransitionInput {
  status: "open" | "closed";
}

function parseInstant(value: string | null | undefined, field: string): Date | null {
  if (value == null) return null;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) {
    throw new ValidationFailedError(`${field} must be a valid timestamp.`);
  }
  return instant;
}

function validateWindow(opensAt: Date | null, closesAt: Date | null, field: string): void {
  if (opensAt !== null && closesAt !== null && closesAt <= opensAt) {
    throw new ValidationFailedError(`${field} must close after it opens.`);
  }
}

function validateTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format();
  } catch {
    throw new ValidationFailedError("timeZone must be a valid IANA time zone.");
  }
}

export function validateId(id: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new NotFoundError();
  }
}

function rowFilter(
  ability: AppAbility,
  subjectName: "RecruitmentCycle" | "Team" | "RecruitmentOpening",
  table: unknown,
): SQL | undefined {
  try {
    return drizzleWhere(ability, "read", subjectName, table as never);
  } catch (error) {
    if (error instanceof NotPermittedError) throw new NotFoundError();
    throw error;
  }
}

const governanceUrl =
  "https://git.cmu.dev/ScottyLabs/governance/raw/branch/main/data/committees.yaml";
const andrewIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9]{0,31}$/);
const governanceSchema = z.object({
  director: andrewIdSchema,
  committees: z.record(
    z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    z.object({
      name: z.string().trim().min(1).max(100),
      director: andrewIdSchema,
    }),
  ),
});

// A read-only suggestion list. No directory changes or grants come from this source.
export function parseGovernance(source: string) {
  if (source.length > 262144) throw new Error("Oversize governance file");
  const data = governanceSchema.parse(parse(source, { maxAliasCount: 0 }));
  if (!Object.keys(data.committees).length) throw new Error("Empty governance file");
  return {
    director: "hbenko",
    committees: Object.entries(data.committees).map(([slug, committee]) => ({
      slug,
      name: committee.name,
      andrewId: slug === "labrador" ? "yh4" : committee.director,
    })),
  };
}

async function requireRubrics(cycleId: string, openingId?: string) {
  const rows = await db
    .select({
      openingId: recruitmentOpening.id,
      status: recruitmentOpening.status,
      criterion: rubricCriterion.name,
    })
    .from(recruitmentOpening)
    .leftJoin(rubric, and(eq(rubric.openingId, recruitmentOpening.id), eq(rubric.status, "active")))
    .leftJoin(rubricCriterion, eq(rubricCriterion.rubricId, rubric.id))
    .where(
      and(
        eq(recruitmentOpening.cycleId, cycleId),
        openingId ? eq(recruitmentOpening.id, openingId) : undefined,
      ),
    );
  if (rows.some((row) => row.status !== "closed" && !row.criterion)) {
    throw new ValidationFailedError(
      "Publish a rubric for every participating committee before scheduling or opening applications.",
    );
  }
}

export const cycleAdminService = {
  async listCycles(ability: AppAbility) {
    const where = rowFilter(ability, "RecruitmentCycle", recruitmentCycle);
    const query = db.select().from(recruitmentCycle).orderBy(desc(recruitmentCycle.createdAt));
    return await (where === undefined ? query : query.where(where));
  },

  async createCycle(ability: AppAbility, createdBy: string, input: CreateCycleInput) {
    assertCan(ability, "create", "RecruitmentCycle", { isSandbox: false });
    const slug = input.slug.trim().toLowerCase();
    const name = input.name.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || name === "") {
      throw new ValidationFailedError("Give the cycle a name with at least one letter or number.");
    }
    const timeZone = input.timeZone ?? "America/New_York";
    validateTimeZone(timeZone);
    const opensAt = parseInstant(input.opensAt, "opensAt");
    const closesAt = parseInstant(input.closesAt, "closesAt");
    validateWindow(opensAt, closesAt, "Application window");
    if (
      input.maxCommitteesPerApplicant != null &&
      (!Number.isInteger(input.maxCommitteesPerApplicant) ||
        input.maxCommitteesPerApplicant < 1 ||
        input.maxCommitteesPerApplicant > 2147483647)
    ) {
      throw new ValidationFailedError("maxCommitteesPerApplicant must be a positive integer.");
    }
    const [existing] = await db
      .select({ name: recruitmentCycle.name })
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.slug, slug));
    if (existing)
      throw new ConflictError(`${existing.name} already exists. Give this cycle a different name.`);
    const now = new Date();
    const [created] = await db
      .insert(recruitmentCycle)
      .values({
        slug,
        name,
        description: input.description ?? null,
        timeZone,
        opensAt,
        closesAt,
        maxCommitteesPerApplicant: input.maxCommitteesPerApplicant ?? null,
        requirePreferenceRanking: input.requirePreferenceRanking ?? false,
        createdBy,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return created;
  },

  async directorOffice(ability: AppAbility) {
    assertCan(ability, "read", "Leadership", {});
    const [row] = await db
      .select()
      .from(recruitDirector)
      .where(eq(recruitDirector.office, directorOffice));
    return { andrewId: row?.andrewId ?? "" };
  },
  async appointDirector(
    ability: AppAbility,
    actorUserId: string,
    andrewId: string,
    previous: string,
  ) {
    assertCan(ability, "appoint", "Leadership", {});
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(recruitDirector)
        .where(eq(recruitDirector.office, directorOffice))
        .for("update");
      if ((current?.andrewId ?? "") !== previous)
        throw new ConflictError("The director changed. Refresh and try again.");
      if (andrewId) {
        const [entry] = await tx
          .select()
          .from(leadership)
          .where(
            and(
              eq(leadership.section, EXEC_SECTION),
              eq(leadership.position, directorOffice),
              eq(leadership.andrewId, andrewId),
            ),
          )
          .for("update");
        if (!entry) throw new NotFoundError();
        if (current)
          await tx
            .update(recruitDirector)
            .set({ andrewId })
            .where(eq(recruitDirector.office, directorOffice));
        else await tx.insert(recruitDirector).values({ office: directorOffice, andrewId });
      } else {
        await tx.delete(recruitDirector).where(eq(recruitDirector.office, directorOffice));
      }
      await tx.insert(auditEvent).values({
        actorUserId,
        action: "leadership.director_changed",
        subjectType: "recruit_director",
        subjectId: directorOffice,
        metadataJson: { previous, andrewId },
        createdAt: new Date(),
      });
    });
    return { andrewId };
  },

  async leadershipList(ability: AppAbility) {
    assertCan(ability, "read", "Leadership", {});
    return db
      .select({
        section: leadership.section,
        position: leadership.position,
        name: leadership.name,
        andrewId: leadership.andrewId,
      })
      .from(leadership)
      .orderBy(asc(leadership.section), asc(leadership.name));
  },

  async saveLeadership(ability: AppAbility, actorUserId: string, entries: Leader[]) {
    assertCan(ability, "read", "Leadership", {});
    // The Exec section is where the Director is appointed from, so it has its own rule.
    for (const entry of entries)
      assertCan(ability, "update", "Leadership", { section: entry.section.trim() });
    if (!entries.length || entries.length > 200)
      throw new ValidationFailedError("Provide 1 to 200 entries.");
    const seen = new Set<string>();
    const rows = entries.map((entry) => {
      const section = entry.section.trim();
      const position = entry.position.trim();
      const name = entry.name.trim();
      const andrewId = entry.andrewId.trim().toLowerCase();
      const id = section + "|" + andrewId;
      if (
        !/^[a-z][a-z0-9]{0,31}$/.test(andrewId) ||
        seen.has(id) ||
        [section, position, name].some((v) => !v || v.length > 120 || /[|\r\n]/.test(v))
      )
        throw new ValidationFailedError(
          "Check names, positions, duplicate entries and Andrew IDs.",
        );
      seen.add(id);
      return { id, section, position, name, andrewId };
    });
    await db.transaction(async (tx) => {
      for (const row of rows) {
        await tx
          .insert(leadership)
          .values(row)
          .onConflictDoUpdate({
            target: leadership.id,
            set: { name: row.name, position: row.position },
          });
      }
      await tx.insert(auditEvent).values({
        actorUserId,
        action: "leadership.saved",
        subjectType: "leadership",
        subjectId: actorUserId,
        metadataJson: { entries: rows.map((r) => r.id) },
        createdAt: new Date(),
      });
    });
    return { count: rows.length };
  },

  async removeLeader(ability: AppAbility, actorUserId: string, section: string, andrewId: string) {
    assertCan(ability, "delete", "Leadership", { section });
    const id = section + "|" + andrewId;
    await db.transaction(async (tx) => {
      const [removed] = await tx.delete(leadership).where(eq(leadership.id, id)).returning();
      if (!removed) throw new NotFoundError();
      await tx.insert(auditEvent).values({
        actorUserId,
        action: "leadership.removed",
        subjectType: "leadership",
        subjectId: id,
        metadataJson: { section, andrewId },
        createdAt: new Date(),
      });
    });
    return { removed: true };
  },

  async boardReviewers(ability: AppAbility, teamId: string) {
    validateId(teamId);
    assertCan(ability, "assign", "ReviewAssignment", { teamId });
    return db
      .select({ name: leadership.name, andrewId: leadership.andrewId })
      .from(leadership)
      .where(eq(leadership.section, "Senior Advisory Board"))
      .orderBy(asc(leadership.name));
  },

  async governance(ability: AppAbility) {
    assertCan(ability, "read", "Invitation", {});
    try {
      const response = await fetch(governanceUrl, {
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error("Governance request failed");
      return parseGovernance(await response.text());
    } catch {
      throw new InternalServerError(
        "Could not read ScottyLabs governance. Existing appointments are unchanged.",
      );
    }
  },

  async directorDefaults(ability: AppAbility) {
    // Only organization admins can read the director invitation directory.
    // Setup-only administrators can read grants but cannot appoint directors.
    assertCan(ability, "read", "Invitation", {});
    const rows = await db.select().from(directorDefault);
    return rows.filter(({ teamId }) =>
      ability.can(
        "grant",
        forSubject("PermissionGrant", { teamId, role: "committee_director" }) as never,
      ),
    );
  },

  async saveDirectorDefault(
    ability: AppAbility,
    actorUserId: string,
    teamId: string,
    value: string,
  ) {
    validateId(teamId);
    assertCan(ability, "grant", "PermissionGrant", { teamId, role: "committee_director" });
    const andrewId = value.trim().toLowerCase();
    if (andrewId && !/^[a-z][a-z0-9]{0,31}$/.test(andrewId)) {
      throw new ValidationFailedError("Use an Andrew ID without the email domain.");
    }
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ id: team.id }).from(team).where(eq(team.id, teamId));
      if (!row) throw new NotFoundError();
      if (andrewId) {
        await tx
          .insert(directorDefault)
          .values({ teamId, andrewId })
          .onConflictDoUpdate({ target: directorDefault.teamId, set: { andrewId } });
      } else {
        await tx.delete(directorDefault).where(eq(directorDefault.teamId, teamId));
      }
      await tx.insert(auditEvent).values({
        actorUserId,
        teamId,
        action: "team.director_default_changed",
        subjectType: "team",
        subjectId: teamId,
        metadataJson: { andrewId },
        createdAt: new Date(),
      });
    });
    return { teamId, andrewId };
  },

  async listTeams(ability: AppAbility) {
    const where = rowFilter(ability, "Team", team);
    const query = db.select().from(team).orderBy(asc(team.displayOrder), asc(team.name));
    return await (where === undefined ? query : query.where(where));
  },

  async createTeam(ability: AppAbility, input: CreateTeamInput) {
    assertCan(ability, "create", "Team", { isSandbox: false });
    const slug = input.slug.trim().toLowerCase();
    const name = input.name.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || name === "") {
      throw new ValidationFailedError(
        "Give the committee a name, and a short name of lowercase letters, numbers and hyphens.",
      );
    }
    const parentTeamId = input.parentTeamId ?? null;
    if (parentTeamId !== null) {
      const [parent] = await db
        .select({ id: team.id })
        .from(team)
        .where(and(eq(team.id, parentTeamId), eq(team.isSandbox, false)));
      if (!parent) throw new NotFoundError();
    }
    const [existing] = await db.select({ name: team.name }).from(team).where(eq(team.slug, slug));
    if (existing)
      throw new ConflictError(
        `The ${existing.name} committee already uses that short name. Choose a different one.`,
      );
    const now = new Date();
    const [created] = await db
      .insert(team)
      .values({
        slug,
        name,
        description: input.description ?? null,
        parentTeamId,
        active: true,
        displayOrder: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return created;
  },

  async listOpenings(ability: AppAbility, cycleId: string) {
    validateId(cycleId);
    const where = rowFilter(ability, "RecruitmentOpening", recruitmentOpening);
    const filter = and(eq(recruitmentOpening.cycleId, cycleId), where);
    const rows = await db
      .select({
        openingId: recruitmentOpening.id,
        teamId: team.id,
        teamSlug: team.slug,
        teamName: team.name,
        status: recruitmentOpening.status,
        opensAt: recruitmentOpening.opensAt,
        closesAt: recruitmentOpening.closesAt,
        applicationLimit: recruitmentOpening.applicationLimit,
        capacity: recruitmentOpening.capacity,
        minimumReviews: recruitmentOpening.minimumReviews,
      })
      .from(recruitmentOpening)
      .innerJoin(team, eq(recruitmentOpening.teamId, team.id))
      .where(filter)
      .orderBy(asc(team.displayOrder), asc(team.name));
    return rows.map((row) => ({
      ...row,
      opensAt: row.opensAt?.toISOString() ?? null,
      closesAt: row.closesAt?.toISOString() ?? null,
      canManageRubric: ability.can("update", forSubject("Rubric", { teamId: row.teamId }) as never),
      canCreateForm: ability.can("create", forSubject("Form", { teamId: row.teamId }) as never),
      canManageApplicants: ability.can(
        "assign",
        forSubject("ReviewAssignment", { teamId: row.teamId }) as never,
      ),
      canReadApplicants: ability.can(
        "readPeerReview",
        forSubject("Review", { teamId: row.teamId }) as never,
      ),
    }));
  },

  async createOpening(ability: AppAbility, cycleId: string, input: CreateOpeningInput) {
    validateId(cycleId);
    const [cycle] = await db
      .select({
        id: recruitmentCycle.id,
        status: recruitmentCycle.status,
        isSandbox: recruitmentCycle.isSandbox,
      })
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.id, cycleId));
    if (!cycle) throw new NotFoundError();
    const { isSandbox } = cycle;
    assertCan(ability, "read", "RecruitmentCycle", { id: cycleId, isSandbox });
    assertCan(ability, "create", "RecruitmentOpening", { teamId: input.teamId, isSandbox });
    assertCycleWritable(cycle);
    const [selectedTeam] = await db
      .select({ id: team.id })
      .from(team)
      .where(and(eq(team.id, input.teamId), eq(team.active, true), eq(team.isSandbox, isSandbox)));
    if (!selectedTeam) throw new NotFoundError();
    const opensAt = parseInstant(input.opensAt, "opensAt");
    const closesAt = parseInstant(input.closesAt, "closesAt");
    validateWindow(opensAt, closesAt, "Opening window");
    if (input.minimumReviews != null) validateReadTarget(input.minimumReviews);
    for (const [field, value] of [
      ["applicationLimit", input.applicationLimit],
      ["capacity", input.capacity],
    ] as const) {
      if (value != null && value < 1) throw new ValidationFailedError(`${field} must be positive.`);
    }
    const [existing] = await db
      .select({ id: recruitmentOpening.id })
      .from(recruitmentOpening)
      .where(
        and(eq(recruitmentOpening.cycleId, cycleId), eq(recruitmentOpening.teamId, input.teamId)),
      );
    if (existing) throw new ConflictError("This team already has an opening in this cycle.");
    const now = new Date();
    const [created] = await db
      .insert(recruitmentOpening)
      .values({
        cycleId,
        teamId: input.teamId,
        status: "draft",
        opensAt,
        closesAt,
        applicationLimit: input.applicationLimit ?? null,
        capacity: input.capacity ?? null,
        minimumReviews: input.minimumReviews ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return created;
  },

  async transitionCycle(
    ability: AppAbility,
    actorUserId: string,
    cycleId: string,
    nextStatus: CycleStatus,
  ) {
    validateId(cycleId);
    const [cycle] = await db
      .select()
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.id, cycleId));
    if (!cycle) throw new NotFoundError();
    assertCan(ability, "update", "RecruitmentCycle", {
      id: cycle.id,
      isSandbox: cycle.isSandbox,
    });
    assertCycleWritable(cycle);
    if (!isLegalCycleTransition(cycle.status, nextStatus)) {
      throw new ConflictError("That cycle transition is not legal from its current status.");
    }

    const now = new Date();
    const today = cycleNow(cycle, now);
    if (cycle.status === "draft") {
      // A past opening date is fine (ADR 0011): nothing opens until somebody
      // presses the button. A past closing date is not, because the cycle
      // could never be opened.
      if (cycle.opensAt === null) {
        throw new ValidationFailedError(
          "Set an application opening date before scheduling this cycle.",
        );
      }
      if (cycle.closesAt !== null && cycle.closesAt <= today) {
        throw new ValidationFailedError(
          "This cycle's closing date has already passed, so it can't be scheduled.",
        );
      }
      const [published] = await db
        .select({ id: form.id })
        .from(form)
        .innerJoin(
          formVersion,
          and(eq(formVersion.formId, form.id), eq(formVersion.status, "published")),
        )
        .where(and(eq(form.cycleId, cycleId), eq(form.kind, "committee")))
        .limit(1);
      if (!published)
        throw new ValidationFailedError(
          "Publish at least one team form before scheduling the cycle.",
        );
    }
    if (cycle.status === "scheduled") {
      if (cycle.opensAt !== null && cycle.opensAt > today) {
        throw new ValidationFailedError("The cycle opening time has not arrived yet.");
      }
      if (cycle.closesAt !== null && cycle.closesAt <= today) {
        throw new ValidationFailedError("The cycle closing time has already passed.");
      }
      const [openOpening] = await db
        .select({ id: recruitmentOpening.id })
        .from(recruitmentOpening)
        .where(and(eq(recruitmentOpening.cycleId, cycleId), eq(recruitmentOpening.status, "open")))
        .limit(1);
      if (!openOpening)
        throw new ValidationFailedError("Open at least one team opening before opening the cycle.");
    }
    if (nextStatus === "scheduled" || nextStatus === "open") await requireRubrics(cycleId);
    if (cycle.status === "reviewing" && nextStatus === "decisions_released") {
      throw new ConflictError(
        "Use Release decisions from the staff workspace to publish all committee outcomes.",
      );
    }

    await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(recruitmentCycle)
        .set({
          status: nextStatus,
          ...(nextStatus === "decisions_released" ? { decisionsReleasedAt: now } : {}),
        })
        .where(and(eq(recruitmentCycle.id, cycleId), eq(recruitmentCycle.status, cycle.status)))
        .returning({ id: recruitmentCycle.id });
      if (!updated)
        throw new ConflictError("The cycle changed during this action. Reload and try again.");
      await tx.insert(auditEvent).values({
        actorUserId,
        cycleId,
        teamId: null,
        action: "cycle.status.changed",
        subjectType: "RecruitmentCycle",
        subjectId: cycleId,
        metadataJson: { oldStatus: cycle.status, newStatus: nextStatus },
        createdAt: now,
      });
    });
    return { id: cycleId, status: nextStatus, updatedAt: now.toISOString() };
  },

  async transitionOpening(
    ability: AppAbility,
    actorUserId: string,
    cycleId: string,
    openingId: string,
    nextStatus: "open" | "closed",
  ) {
    validateId(cycleId);
    validateId(openingId);
    const [row] = await db
      .select({
        opening: recruitmentOpening,
        cycleStatus: recruitmentCycle.status,
        cycleOpensAt: recruitmentCycle.opensAt,
        cycleClosesAt: recruitmentCycle.closesAt,
        clockOffsetSeconds: recruitmentCycle.clockOffsetSeconds,
      })
      .from(recruitmentOpening)
      .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
      .where(and(eq(recruitmentOpening.id, openingId), eq(recruitmentOpening.cycleId, cycleId)));
    if (!row) throw new NotFoundError();
    assertCan(ability, "update", "RecruitmentOpening", {
      teamId: row.opening.teamId,
      cycleId: row.opening.cycleId,
      isSandbox: row.opening.isSandbox,
    });
    assertCycleWritable({ status: row.cycleStatus });
    if (
      row.opening.status === "closed" ||
      row.opening.status === nextStatus ||
      (row.opening.status === "draft" && nextStatus !== "open") ||
      (row.opening.status === "open" && nextStatus !== "closed")
    ) {
      throw new ConflictError("That opening transition is not legal from its current status.");
    }

    const now = new Date();
    const today = cycleNow(row, now);
    if (nextStatus === "open") {
      if (row.cycleStatus !== "scheduled" && row.cycleStatus !== "open") {
        throw new ValidationFailedError("Schedule the cycle before opening a team.");
      }
      if (
        (row.cycleOpensAt !== null && row.cycleOpensAt > today) ||
        (row.opening.opensAt !== null && row.opening.opensAt > today)
      ) {
        throw new ValidationFailedError("The application opening time has not arrived yet.");
      }
      if (
        (row.cycleClosesAt !== null && row.cycleClosesAt <= today) ||
        (row.opening.closesAt !== null && row.opening.closesAt <= today)
      ) {
        throw new ValidationFailedError("The application closing time has already passed.");
      }
      const [published] = await db
        .select({ id: form.id })
        .from(form)
        .innerJoin(
          formVersion,
          and(eq(formVersion.formId, form.id), eq(formVersion.status, "published")),
        )
        .where(and(eq(form.openingId, openingId), eq(form.cycleId, cycleId)))
        .limit(1);
      if (!published)
        throw new ValidationFailedError(
          "Publish the committee application form before opening it.",
        );
      await requireRubrics(cycleId, openingId);
    }

    await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(recruitmentOpening)
        .set({ status: nextStatus })
        .where(
          and(
            eq(recruitmentOpening.id, openingId),
            eq(recruitmentOpening.cycleId, cycleId),
            eq(recruitmentOpening.status, row.opening.status),
          ),
        )
        .returning({ id: recruitmentOpening.id });
      if (!updated)
        throw new ConflictError("The opening changed during this action. Reload and try again.");
      await tx.insert(auditEvent).values({
        actorUserId,
        cycleId,
        teamId: row.opening.teamId,
        action: "recruitment_opening.status.changed",
        subjectType: "RecruitmentOpening",
        subjectId: openingId,
        metadataJson: { oldStatus: row.opening.status, newStatus: nextStatus },
        createdAt: now,
      });
    });
    return { openingId, status: nextStatus, updatedAt: now.toISOString() };
  },
};
