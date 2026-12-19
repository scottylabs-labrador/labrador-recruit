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
import { and, asc, eq, isNull, isNotNull, ne, notInArray, sql } from "drizzle-orm";

import { db, type Transaction } from "../lib/db.ts";
import { NotFoundError, ConflictError } from "../middlewares/errorHandler.ts";

type Result = "offered" | "waitlisted" | "rejected";
export type Outcome = Result | "pending";
export interface CommitteeBoard {
  editable: boolean;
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

function eligible(cycleId?: string) {
  return and(
    cycleId ? eq(recruitmentOpening.cycleId, cycleId) : undefined,
    eq(candidateProfile.cycleId, recruitmentOpening.cycleId),
    eq(recruitmentOpening.teamId, application.teamId),
    isNotNull(application.submittedAt),
    isNull(application.withdrawnAt),
    notInArray(application.status, ["draft", "withdrawn"]),
  );
}

// A committee makes an offer. Only the applicant can accept one.
// An undo returns the application to review and supersedes its earlier event.
const outcome = sql<Outcome>`case when ${application.status} = 'decided' then coalesce((
select ${applicationStatusEvent.event}::text from ${applicationStatusEvent}
where ${applicationStatusEvent.applicationId} = ${application.id}
and ${applicationStatusEvent.event} in ('offered','waitlisted','rejected')
order by ${applicationStatusEvent.createdAt} desc, ${applicationStatusEvent.id} desc limit 1
),'pending') else 'pending' end`;

function decisions(tx: Transaction, cycleId: string) {
  return tx
    .select({
      applicationId: application.id,
      profile: candidateProfile.id,
      applicant: user.id,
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
    .where(eligible(cycleId))
    .orderBy(asc(team.name), asc(user.name), asc(application.id));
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
  cycleId: string,
  teamId: string,
  actor: string,
): Promise<CommitteeBoard> {
  return db.transaction(async (tx) => {
    const { editable } = await cycleState(tx, cycleId);
    const all = await decisions(tx, cycleId);
    const offers = new Map<string, string[]>();
    for (const row of all) {
      if (row.teamId !== teamId && row.outcome === "offered") {
        const names = offers.get(row.profile) ?? [];
        names.push(row.committee);
        offers.set(row.profile, names);
      }
    }
    return {
      editable,
      rows: all
        .filter((row) => row.teamId === teamId && row.applicant !== actor)
        .map((row) => ({
          applicationId: row.applicationId,
          name: row.name,
          outcome: row.outcome,
          otherOffers: offers.get(row.profile) ?? [],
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
        eq(application.status, "decided"),
        isNotNull(recruitmentCycle.decisionsReleasedAt),
      ),
    )
    .orderBy(asc(team.name));
  return rows.filter((row): row is ApplicantResult => row.outcome !== "pending");
}
