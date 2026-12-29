import { permissionGrant, recruitmentCycle, sandboxViewAs, team, user } from "@recruit/db/schema";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";

import { ValidationFailedError } from "../middlewares/errorHandler.ts";
import { currentCycleOrder, hasOpened, visibleCycleWhere } from "./cycleVisibility.ts";
import { APPLICANT_VISIBLE_CYCLE_STATUSES } from "./cycleVisibility.ts";
import { db } from "./db.ts";

/** The test cycle: who is using it, as whom, and what time it is there. See ADR 0014. */

type Reader = Pick<typeof db, "select">;

/** What a cycle's dates are compared with. Real time, except in the test cycle. */
export function cycleNow(cycle: { clockOffsetSeconds: number }, now = new Date()): Date {
  return new Date(now.getTime() + cycle.clockOffsetSeconds * 1000);
}

export const liveDeveloper = (now: Date) =>
  and(
    eq(permissionGrant.role, "developer"),
    isNull(permissionGrant.revokedAt),
    gt(permissionGrant.expiresAt, now),
  );

export interface SandboxStanding {
  isDeveloper: boolean;
  /** Null when nobody has made a test cycle. */
  cycleId: string | null;
  /** The role this developer is seeing it as. Null for everybody else. */
  view: { role: typeof sandboxViewAs.$inferSelect.role; teamId: string | null } | null;
}

/**
 * One caller's standing in the test cycle, read on every request.
 *
 * A view counts only while developer access is live. One left behind by access
 * that ended is ignored, rather than locking somebody out of their real work.
 */
export async function sandboxStanding(
  userId: string,
  now = new Date(),
  reader: Reader = db,
): Promise<SandboxStanding> {
  const [cycle] = await reader
    .select({ id: recruitmentCycle.id })
    .from(recruitmentCycle)
    .where(eq(recruitmentCycle.isSandbox, true));
  const [grant] = await reader
    .select({ role: sandboxViewAs.role, teamId: sandboxViewAs.teamId })
    .from(permissionGrant)
    .leftJoin(sandboxViewAs, eq(sandboxViewAs.userId, permissionGrant.userId))
    .where(and(eq(permissionGrant.userId, userId), liveDeveloper(now)))
    .limit(1);
  return {
    isDeveloper: grant !== undefined,
    cycleId: cycle?.id ?? null,
    view: cycle && grant?.role ? { role: grant.role, teamId: grant.teamId } : null,
  };
}

export async function sandboxTeamIds(): Promise<string[]> {
  const rows = await db.select({ id: team.id }).from(team).where(eq(team.isSandbox, true));
  return rows.map((row) => row.id);
}

/**
 * The cycle an applicant is applying to, and the time to judge its dates by.
 *
 * The one place that decides it, so that the catalogue, a draft and a submission
 * cannot disagree. A developer viewing the test cycle gets that one, whichever
 * role they are viewing it as. Everybody else gets the current real cycle.
 */
export async function applicantCycle(userId: string | null, now = new Date()) {
  const standing = userId ? await sandboxStanding(userId, now) : null;
  if (standing?.view) {
    const [cycle] = await db
      .select()
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.isSandbox, true));
    if (!cycle) return null;
    const at = cycleNow(cycle, now);
    const visible =
      (APPLICANT_VISIBLE_CYCLE_STATUSES as readonly string[]).includes(cycle.status) &&
      hasOpened(cycle.opensAt, at);
    return visible ? { cycle, at } : null;
  }
  const [cycle] = await db
    .select()
    .from(recruitmentCycle)
    .where(visibleCycleWhere(now))
    // The most recently opened one. There is deliberately no "is current" flag:
    // two rows could both claim it, and "which cycle am I applying to" would
    // have two answers.
    .orderBy(currentCycleOrder)
    .limit(1);
  return cycle ? { cycle, at: now } : null;
}

/**
 * Refuses to give work in the test cycle to a real committee member.
 *
 * They could not open it, and it would look like a real assignment. Developers
 * and the fictional reviewers can have it. A fictional id contains a hyphen,
 * which no Andrew ID does.
 */
export async function assertSandboxRecipients(
  reader: Reader,
  cycle: { isSandbox: boolean },
  userIds: readonly string[],
  now = new Date(),
): Promise<void> {
  if (!cycle.isSandbox || userIds.length === 0) return;
  const developers = await reader
    .select({ id: user.id })
    .from(user)
    .innerJoin(permissionGrant, eq(permissionGrant.userId, user.id))
    .where(and(inArray(user.id, [...userIds]), liveDeveloper(now)));
  const refused = userIds.filter(
    (id) => !id.includes("-") && !developers.some((person) => person.id === id),
  );
  if (refused.length)
    throw new ValidationFailedError(
      `Only developers and the made-up reviewers can work in the test cycle: ${refused.join(", ")}.`,
    );
}
