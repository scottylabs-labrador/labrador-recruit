import type { AppAbility } from "@recruit/access-control";
import { buildSandbox, clearSandbox, type SandboxStage } from "@recruit/db/sandbox";
import {
  application,
  auditEvent,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  reviewAssignment,
  sandboxViewAs,
  team,
} from "@recruit/db/schema";
import { and, asc, eq, inArray, ne, notExists, sql } from "drizzle-orm";

import { assertCan } from "../lib/authorize.ts";
import { db, type Transaction } from "../lib/db.ts";
import { cycleNow, sandboxStanding } from "../lib/sandbox.ts";
import { ConflictError, ValidationFailedError } from "../middlewares/errorHandler.ts";

/** Resetting, dating and viewing the test cycle. See ADR 0014. */

export type SandboxRole = "committee_director" | "question_editor" | "reviewer" | "applicant";

export interface SandboxState {
  /** Null when nobody has made one. */
  cycle: {
    id: string;
    name: string;
    status: string;
    timeZone: string;
    /** The date and time in the test cycle. */
    now: string;
    /** Whether somebody has moved it away from the real one. */
    dateChanged: boolean;
    opensAt: string | null;
    closesAt: string | null;
    reviewClosesAt: string | null;
    teams: { id: string; name: string }[];
  } | null;
  view: { role: SandboxRole; teamId: string | null } | null;
}

export interface SandboxViewInput {
  role: SandboxRole;
  /** Required for every role except applicant. */
  teamId?: string;
}

const MAX_YEARS = 5;
const YEAR_SECONDS = 365 * 24 * 60 * 60;
/** How many applications somebody starting as a reviewer is given if they have none. */
const FIRST_READS = 3;

async function sandboxCycle(tx: Transaction) {
  const [cycle] = await tx
    .select()
    .from(recruitmentCycle)
    .where(eq(recruitmentCycle.isSandbox, true))
    .for("update");
  if (!cycle) throw new ConflictError("There is no test cycle yet. Make one first.");
  return cycle;
}

/** One reset at a time. A second would not see the first one's cycle, and would collide with it. */
const lockSandbox = (tx: Transaction) => tx.execute(sql`SELECT pg_advisory_xact_lock(8462017)`);

/** Gives a developer something to read, so that seeing it as a reviewer is one click. */
async function assignFirstReads(
  tx: Transaction,
  userId: string,
  cycle: { id: string; reviewClosesAt: Date | null },
  teamId: string,
  now: Date,
) {
  const [held] = await tx
    .select({ id: reviewAssignment.id })
    .from(reviewAssignment)
    .where(
      and(
        eq(reviewAssignment.reviewerId, userId),
        eq(reviewAssignment.teamId, teamId),
        ne(reviewAssignment.status, "cancelled"),
        ne(reviewAssignment.status, "conflicted"),
      ),
    )
    .limit(1);
  if (held) return;
  const rows = await tx
    .select({ id: application.id })
    .from(application)
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .where(
      and(
        eq(application.teamId, teamId),
        inArray(application.status, ["submitted", "under_review"]),
        ne(candidateProfile.userId, userId),
        notExists(
          tx
            .select({ id: reviewAssignment.id })
            .from(reviewAssignment)
            .where(
              and(
                eq(reviewAssignment.applicationId, application.id),
                eq(reviewAssignment.reviewerId, userId),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(application.submittedAt), asc(application.id))
    .limit(FIRST_READS);
  if (!rows.length) return;
  const created = await tx
    .insert(reviewAssignment)
    .values(
      rows.map((row) => ({
        applicationId: row.id,
        teamId,
        reviewerId: userId,
        assignedBy: userId,
        assignedAt: now,
        dueAt: cycle.reviewClosesAt,
      })),
    )
    .returning({ id: reviewAssignment.id, applicationId: reviewAssignment.applicationId });
  await tx.insert(auditEvent).values(
    created.map((row) => ({
      actorUserId: userId,
      cycleId: cycle.id,
      teamId,
      action: "assignment.created",
      subjectType: "review_assignment",
      subjectId: row.id,
      metadataJson: { applicationId: row.applicationId, reviewerId: userId },
      createdAt: now,
    })),
  );
}

async function endView(tx: Transaction, userId: string, cycleId: string, now: Date) {
  const [ended] = await tx
    .delete(sandboxViewAs)
    .where(eq(sandboxViewAs.userId, userId))
    .returning();
  if (!ended) return;
  await tx.insert(auditEvent).values({
    actorUserId: userId,
    cycleId,
    teamId: ended.teamId,
    action: "sandbox.view_as_stopped",
    subjectType: "sandbox_view_as",
    subjectId: userId,
    metadataJson: { role: ended.role },
    createdAt: now,
  });
}

export const sandboxService = {
  async read(ability: AppAbility, userId: string): Promise<SandboxState> {
    assertCan(ability, "read", "Sandbox", {});
    const { view } = await sandboxStanding(userId);
    const [cycle] = await db
      .select()
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.isSandbox, true));
    if (!cycle) return { cycle: null, view: null };
    const teams = await db
      .select({ id: team.id, name: team.name })
      .from(recruitmentOpening)
      .innerJoin(team, eq(team.id, recruitmentOpening.teamId))
      .where(eq(recruitmentOpening.cycleId, cycle.id))
      .orderBy(asc(team.displayOrder));
    return {
      cycle: {
        id: cycle.id,
        name: cycle.name,
        status: cycle.status,
        timeZone: cycle.timeZone,
        now: cycleNow(cycle).toISOString(),
        dateChanged: cycle.clockOffsetSeconds !== 0,
        opensAt: cycle.opensAt?.toISOString() ?? null,
        closesAt: cycle.closesAt?.toISOString() ?? null,
        reviewClosesAt: cycle.reviewClosesAt?.toISOString() ?? null,
        teams,
      },
      view,
    };
  },

  /** Throws the test cycle away and makes a new one, back on the real date. */
  async reset(ability: AppAbility, userId: string, stage: SandboxStage): Promise<SandboxState> {
    assertCan(ability, "update", "Sandbox", {});
    const now = new Date();
    await db.transaction(async (tx) => {
      await lockSandbox(tx);
      await clearSandbox(tx);
      const cycleId = await buildSandbox(tx, { createdBy: userId, stage, now });
      await tx.insert(auditEvent).values({
        actorUserId: userId,
        cycleId,
        action: "sandbox.reset",
        subjectType: "RecruitmentCycle",
        subjectId: cycleId,
        metadataJson: { stage },
        createdAt: now,
      });
    });
    return await sandboxService.read(ability, userId);
  },

  async remove(ability: AppAbility, userId: string): Promise<void> {
    assertCan(ability, "delete", "Sandbox", {});
    const now = new Date();
    await db.transaction(async (tx) => {
      await lockSandbox(tx);
      const { id } = await sandboxCycle(tx);
      await clearSandbox(tx);
      await tx.insert(auditEvent).values({
        actorUserId: userId,
        cycleId: id,
        action: "sandbox.deleted",
        subjectType: "RecruitmentCycle",
        subjectId: id,
        metadataJson: {},
        createdAt: now,
      });
    });
  },

  /** Moves the test cycle's clock, which keeps ticking from there. Null puts the real date back. */
  async setDate(ability: AppAbility, userId: string, date: string | null): Promise<SandboxState> {
    assertCan(ability, "update", "Sandbox", {});
    const now = new Date();
    const offset =
      date === null ? 0 : Math.round((new Date(date).getTime() - now.getTime()) / 1000);
    if (!Number.isFinite(offset) || Math.abs(offset) > MAX_YEARS * YEAR_SECONDS)
      throw new ValidationFailedError(`Choose a date within ${MAX_YEARS} years of today.`);
    await db.transaction(async (tx) => {
      const cycle = await sandboxCycle(tx);
      await tx
        .update(recruitmentCycle)
        .set({ clockOffsetSeconds: offset })
        .where(and(eq(recruitmentCycle.id, cycle.id), eq(recruitmentCycle.isSandbox, true)));
      await tx.insert(auditEvent).values({
        actorUserId: userId,
        cycleId: cycle.id,
        action: "sandbox.date_changed",
        subjectType: "RecruitmentCycle",
        subjectId: cycle.id,
        metadataJson: { before: cycle.clockOffsetSeconds, after: offset },
        createdAt: now,
      });
    });
    return await sandboxService.read(ability, userId);
  },

  async startView(
    ability: AppAbility,
    userId: string,
    input: SandboxViewInput,
  ): Promise<SandboxState> {
    assertCan(ability, "update", "Sandbox", {});
    const { role } = input;
    const teamId = role === "applicant" ? null : (input.teamId ?? null);
    const now = new Date();
    await db.transaction(async (tx) => {
      const cycle = await sandboxCycle(tx);
      if (role !== "applicant") {
        const teams = await tx.select({ id: team.id }).from(team).where(eq(team.isSandbox, true));
        if (!teams.some((row) => row.id === teamId))
          throw new ValidationFailedError("Choose one of the test committees.");
      }
      await endView(tx, userId, cycle.id, now);
      await tx.insert(sandboxViewAs).values({ userId, role, teamId, startedAt: now });
      if (role === "reviewer" && teamId) await assignFirstReads(tx, userId, cycle, teamId, now);
      await tx.insert(auditEvent).values({
        actorUserId: userId,
        cycleId: cycle.id,
        teamId,
        action: "sandbox.view_as_started",
        subjectType: "sandbox_view_as",
        subjectId: userId,
        metadataJson: { role },
        createdAt: now,
      });
    });
    return await sandboxService.read(ability, userId);
  },

  async stopView(ability: AppAbility, userId: string): Promise<void> {
    assertCan(ability, "update", "Sandbox", {});
    await db.transaction(async (tx) => {
      const cycle = await sandboxCycle(tx);
      await endView(tx, userId, cycle.id, new Date());
    });
  },
};
