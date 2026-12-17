import type { AppAbility } from "@recruit/access-control";
import { drizzleWhere, NotPermittedError } from "@recruit/access-control";
import { recruitmentCycle, recruitmentOpening, team } from "@recruit/db/schema";
import { and, asc, desc, eq, type SQL } from "drizzle-orm";

import { assertCan } from "../lib/authorize.ts";
import { db } from "../lib/db.ts";
import { ConflictError, NotFoundError, ValidationFailedError } from "../middlewares/errorHandler.ts";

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

function validateId(id: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new NotFoundError();
  }
}

function rowFilter(ability: AppAbility, subjectName: "RecruitmentCycle" | "Team" | "RecruitmentOpening", table: unknown): SQL | undefined {
  return drizzleWhere(ability, "read", subjectName, table as never);
}

export const cycleAdminService = {
  async listCycles(ability: AppAbility) {
    const where = rowFilter(ability, "RecruitmentCycle", recruitmentCycle);
    const query = db.select().from(recruitmentCycle).orderBy(desc(recruitmentCycle.createdAt));
    return await (where === undefined ? query : query.where(where));
  },

  async createCycle(ability: AppAbility, createdBy: string, input: CreateCycleInput) {
    assertCan(ability, "create", "RecruitmentCycle", {});
    const slug = input.slug.trim().toLowerCase();
    const name = input.name.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || name === "") {
      throw new ValidationFailedError("Provide a name and a lowercase, hyphenated slug.");
    }
    const timeZone = input.timeZone ?? "America/New_York";
    validateTimeZone(timeZone);
    const opensAt = parseInstant(input.opensAt, "opensAt");
    const closesAt = parseInstant(input.closesAt, "closesAt");
    validateWindow(opensAt, closesAt, "Application window");
    if (input.maxCommitteesPerApplicant != null && input.maxCommitteesPerApplicant < 1) {
      throw new ValidationFailedError("maxCommitteesPerApplicant must be positive.");
    }
    const [existing] = await db.select({ id: recruitmentCycle.id }).from(recruitmentCycle).where(eq(recruitmentCycle.slug, slug));
    if (existing) throw new ConflictError("A cycle with that slug already exists.");
    const now = new Date();
    const [created] = await db.insert(recruitmentCycle).values({
      slug, name, description: input.description ?? null, timeZone, opensAt, closesAt,
      maxCommitteesPerApplicant: input.maxCommitteesPerApplicant ?? null,
      requirePreferenceRanking: input.requirePreferenceRanking ?? false,
      createdBy, createdAt: now, updatedAt: now,
    }).returning();
    return created;
  },

  async listTeams(ability: AppAbility) {
    const where = rowFilter(ability, "Team", team);
    const query = db.select().from(team).orderBy(asc(team.displayOrder), asc(team.name));
    return await (where === undefined ? query : query.where(where));
  },

  async createTeam(ability: AppAbility, input: CreateTeamInput) {
    assertCan(ability, "create", "Team", {});
    const slug = input.slug.trim().toLowerCase();
    const name = input.name.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || name === "") {
      throw new ValidationFailedError("Provide a name and a lowercase, hyphenated slug.");
    }
    const parentTeamId = input.parentTeamId ?? null;
    if (parentTeamId !== null) {
      const [parent] = await db.select({ id: team.id }).from(team).where(eq(team.id, parentTeamId));
      if (!parent) throw new NotFoundError();
    }
    const [existing] = await db.select({ id: team.id }).from(team).where(eq(team.slug, slug));
    if (existing) throw new ConflictError("A team with that slug already exists.");
    const now = new Date();
    const [created] = await db.insert(team).values({
      slug, name, description: input.description ?? null, parentTeamId,
      active: true, displayOrder: 0, createdAt: now, updatedAt: now,
    }).returning();
    return created;
  },

  async listOpenings(ability: AppAbility, cycleId: string) {
    validateId(cycleId);
    let where: SQL | undefined;
    try {
      where = rowFilter(ability, "RecruitmentOpening", recruitmentOpening);
    } catch (error) {
      if (error instanceof NotPermittedError) throw new NotFoundError();
      throw error;
    }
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
    return rows.map((row) => ({ ...row, opensAt: row.opensAt?.toISOString() ?? null, closesAt: row.closesAt?.toISOString() ?? null }));
  },

  async createOpening(ability: AppAbility, cycleId: string, input: CreateOpeningInput) {
    validateId(cycleId);
    const [cycle] = await db
      .select({ id: recruitmentCycle.id, status: recruitmentCycle.status })
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.id, cycleId));
    if (!cycle) throw new NotFoundError();
    assertCan(ability, "read", "RecruitmentCycle", { id: cycleId });
    assertCan(ability, "create", "RecruitmentOpening", { teamId: input.teamId });
    if (cycle.status === "archived") {
      throw new ValidationFailedError("Archived cycles are read-only.");
    }
    const [selectedTeam] = await db.select({ id: team.id }).from(team).where(and(eq(team.id, input.teamId), eq(team.active, true)));
    if (!selectedTeam) throw new NotFoundError();
    const opensAt = parseInstant(input.opensAt, "opensAt");
    const closesAt = parseInstant(input.closesAt, "closesAt");
    validateWindow(opensAt, closesAt, "Opening window");
    for (const [field, value] of [["applicationLimit", input.applicationLimit], ["capacity", input.capacity], ["minimumReviews", input.minimumReviews]] as const) {
      if (value != null && value < 1) throw new ValidationFailedError(`${field} must be positive.`);
    }
    const [existing] = await db.select({ id: recruitmentOpening.id }).from(recruitmentOpening)
      .where(and(eq(recruitmentOpening.cycleId, cycleId), eq(recruitmentOpening.teamId, input.teamId)));
    if (existing) throw new ConflictError("This team already has an opening in this cycle.");
    const now = new Date();
    const [created] = await db.insert(recruitmentOpening).values({
      cycleId, teamId: input.teamId, status: "draft", opensAt, closesAt,
      applicationLimit: input.applicationLimit ?? null, capacity: input.capacity ?? null,
      minimumReviews: input.minimumReviews ?? null, createdAt: now, updatedAt: now,
    }).returning();
    return created;
  },
};
