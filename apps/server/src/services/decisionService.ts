import type { AppAbility } from "@recruit/access-control";
import { drizzleWhere, forSubject } from "@recruit/access-control";
import {
  application,
  applicationStatusEvent,
  auditEvent,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  team,
  user,
} from "@recruit/db/schema";
import { and, asc, eq, isNull, isNotNull, ne, notInArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { db, type Transaction } from "../lib/db.ts";
import { sandboxStanding } from "../lib/sandbox.ts";
import { NotFoundError, ConflictError } from "../middlewares/errorHandler.ts";

type Result = "offered" | "waitlisted" | "rejected";
export type Outcome = Result | "pending";
export interface CommitteeBoard {
  editable: boolean;
  /** False for the Director of ScottyLabs, who reads a committee's decisions and does not make them. */
  canDecide: boolean;
  rows: Array<{ applicationId: string; name: string; outcome: Outcome; otherOffers: string[] }>;
}
export interface ReleaseBoard {
  editable: boolean;
  released: boolean;
  rows: Array<{
    committee: string;
    pending: number;
    offered: number;
    waitlisted: number;
    rejected: number;
  }>;
}
export interface ApplicantResult {
  committee: string;
  cycle: string;
  outcome: Result;
  applicationId: string;
}

// The same people's applications to other committees.
const elsewhere = alias(application, "elsewhere");

function submitted(row: typeof application | typeof elsewhere) {
  return and(
    isNotNull(row.submittedAt),
    isNull(row.withdrawnAt),
    notInArray(row.status, ["draft", "withdrawn"]),
  );
}

function eligible(cycleId?: string) {
  return and(
    cycleId ? eq(recruitmentOpening.cycleId, cycleId) : undefined,
    eq(candidateProfile.cycleId, recruitmentOpening.cycleId),
    eq(recruitmentOpening.teamId, application.teamId),
    submitted(application),
  );
}

// A committee makes an offer. Only the applicant can accept one.
// An undo returns the application to review and supersedes its earlier event.
function outcomeOf(row: typeof application | typeof elsewhere) {
  return sql<Outcome>`case when ${row.status} = 'decided' then coalesce((
select ${applicationStatusEvent.event}::text from ${applicationStatusEvent}
where ${applicationStatusEvent.applicationId} = ${row.id}
and ${applicationStatusEvent.event} in ('offered','waitlisted','rejected')
order by ${applicationStatusEvent.createdAt} desc, ${applicationStatusEvent.id} desc limit 1
),'pending') else 'pending' end`;
}
const outcome = outcomeOf(application);

/** Every decision in the cycle unless `only` narrows it. Only a release may ask for them all. */
function decisions(tx: Transaction, cycleId: string, only?: SQL) {
  return tx
    .select({
      applicationId: application.id,
      name: user.name,
      teamId: team.id,
      committee: team.name,
      outcome,
    })
    .from(application)
    .innerJoin(recruitmentOpening, eq(application.openingId, recruitmentOpening.id))
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .innerJoin(user, eq(user.id, candidateProfile.userId))
    .innerJoin(team, eq(team.id, application.teamId))
    .where(and(eligible(cycleId), only))
    .orderBy(asc(team.name), asc(user.name), asc(application.id));
}

/**
 * Which other committees accepted the applicants `own` selects, by name only.
 *
 * The one place a committee learns anything about another (product rule 8, ADR
 * 0010), so the query is what keeps it narrow. It starts from the caller's own
 * applications and returns their ids. Nothing else about the other application
 * is selected, and an outcome that is not an acceptance never leaves the database.
 */
function acceptedElsewhere(tx: Transaction, cycleId: string, own: SQL | undefined) {
  return tx
    .select({ applicationId: application.id, committee: team.name })
    .from(application)
    .innerJoin(recruitmentOpening, eq(application.openingId, recruitmentOpening.id))
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .innerJoin(
      elsewhere,
      and(
        eq(elsewhere.candidateProfileId, application.candidateProfileId),
        ne(elsewhere.teamId, application.teamId),
        submitted(elsewhere),
      ),
    )
    .innerJoin(team, eq(team.id, elsewhere.teamId))
    .where(and(eligible(cycleId), own, eq(outcomeOf(elsewhere), "offered")))
    .orderBy(asc(team.name));
}

async function cycleState(tx: Transaction, cycleId: string, writing = false) {
  const query = tx.select().from(recruitmentCycle).where(eq(recruitmentCycle.id, cycleId));
  const [cycle] = await (writing ? query.for("update") : query);
  if (!cycle) throw new NotFoundError();
  const released = cycle.decisionsReleasedAt !== null;
  const editable = cycle.status === "reviewing" && !released;
  if (writing && !editable)
    throw new ConflictError("Decisions can only change during review, before release.");
  return { editable, released };
}

export function committeeBoard(
  ability: AppAbility,
  cycleId: string,
  teamId: string,
  actor: string,
): Promise<CommitteeBoard> {
  const own = and(
    drizzleWhere(ability, "read", "Application", application),
    eq(application.teamId, teamId),
    // A director who also applied must not see their own result early.
    ne(candidateProfile.userId, actor),
  );
  return db.transaction(async (tx) => {
    const { editable } = await cycleState(tx, cycleId);
    const rows = await decisions(tx, cycleId, own);
    const offers = new Map<string, string[]>();
    for (const { applicationId, committee } of await acceptedElsewhere(tx, cycleId, own))
      offers.set(applicationId, [...(offers.get(applicationId) ?? []), committee]);
    return {
      editable,
      canDecide: ability.can("update", forSubject("Decision", { teamId }) as never),
      rows: rows.map((row) => ({
        applicationId: row.applicationId,
        name: row.name,
        outcome: row.outcome,
        otherOffers: offers.get(row.applicationId) ?? [],
      })),
    };
  });
}

export function saveDecision(
  cycleId: string,
  teamId: string,
  actor: string,
  applicationId: string,
  next: Outcome,
  expected: Outcome,
) {
  return db.transaction(async (tx) => {
    await cycleState(tx, cycleId, true);
    const [row] = await tx
      .select({ status: application.status, updatedAt: application.updatedAt, outcome })
      .from(application)
      .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
      .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
      .where(
        and(
          eligible(cycleId),
          eq(application.id, applicationId),
          eq(application.teamId, teamId),
          ne(candidateProfile.userId, actor),
        ),
      )
      .for("update", { of: application });
    if (!row) throw new NotFoundError();
    if (row.outcome !== expected)
      throw new ConflictError("Another director changed this decision. Refresh and try again.");
    if (next === row.outcome) return { ok: true };
    const now = new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1));
    const status = next === "pending" ? "under_review" : "decided";
    await tx
      .update(application)
      .set({ status, updatedAt: now })
      .where(eq(application.id, applicationId));
    await tx.insert(applicationStatusEvent).values({
      applicationId,
      changedBy: actor,
      oldStatus: row.status,
      newStatus: status,
      event: next === "pending" ? "review_started" : next,
      createdAt: now,
    });
    await tx.insert(auditEvent).values({
      cycleId,
      teamId,
      actorUserId: actor,
      action: next === "pending" ? "decision.undone" : "decision.saved",
      subjectType: "application",
      subjectId: applicationId,
      createdAt: now,
    });
    return { ok: true };
  });
}

export function releaseBoard(cycleId: string): Promise<ReleaseBoard> {
  return db.transaction(async (tx) => {
    const state = await cycleState(tx, cycleId);
    const counts = new Map<string, ReleaseBoard["rows"][number]>();
    const openings = await tx
      .select({ teamId: team.id, committee: team.name })
      .from(recruitmentOpening)
      .innerJoin(team, eq(team.id, recruitmentOpening.teamId))
      .where(eq(recruitmentOpening.cycleId, cycleId))
      .orderBy(asc(team.name));
    for (const opening of openings)
      counts.set(opening.teamId, {
        committee: opening.committee,
        pending: 0,
        offered: 0,
        waitlisted: 0,
        rejected: 0,
      });
    for (const row of await decisions(tx, cycleId)) {
      const group = counts.get(row.teamId);
      if (group) group[row.outcome]++;
    }
    return { ...state, rows: [...counts.values()] };
  });
}

export function releaseAll(cycleId: string, actor: string) {
  return db.transaction(async (tx) => {
    await cycleState(tx, cycleId, true);
    await tx
      .select({ id: application.id })
      .from(application)
      .innerJoin(recruitmentOpening, eq(application.openingId, recruitmentOpening.id))
      .where(eq(recruitmentOpening.cycleId, cycleId))
      .orderBy(asc(application.id))
      .for("update", { of: application });
    const rows = await decisions(tx, cycleId);
    if (!rows.length || rows.some((row) => row.outcome === "pending"))
      throw new ConflictError("Every submitted application needs a decision before release.");
    const now = new Date();
    await tx
      .update(recruitmentCycle)
      .set({ status: "decisions_released", decisionsReleasedAt: now, updatedAt: now })
      .where(eq(recruitmentCycle.id, cycleId));
    await tx.insert(auditEvent).values({
      cycleId,
      actorUserId: actor,
      action: "decisions.released",
      subjectType: "recruitment_cycle",
      subjectId: cycleId,
      metadataJson: { count: rows.length },
      createdAt: now,
    });
    return { ok: true };
  });
}

export async function applicantResults(actor: string): Promise<ApplicantResult[]> {
  // A developer viewing the test cycle sees results from it, and only then.
  const inSandbox = (await sandboxStanding(actor)).view !== null;
  const rows = await db
    .select({
      applicationId: application.id,
      cycle: recruitmentCycle.name,
      committee: team.name,
      outcome,
    })
    .from(application)
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
    .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, candidateProfile.cycleId))
    .innerJoin(team, eq(team.id, application.teamId))
    .where(
      and(
        eligible(),
        eq(candidateProfile.userId, actor),
        eq(recruitmentCycle.isSandbox, inSandbox),
        eq(application.status, "decided"),
        isNotNull(recruitmentCycle.decisionsReleasedAt),
      ),
    )
    .orderBy(asc(team.name));
  return rows.filter((row): row is ApplicantResult => row.outcome !== "pending");
}
