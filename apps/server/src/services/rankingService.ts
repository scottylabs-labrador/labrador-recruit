import {
  application,
  auditEvent,
  candidateProfile,
  rankingSnapshot,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  reviewScore,
  rubric,
  rubricCriterion,
  user,
} from "@recruit/db/schema";
import { and, asc, desc, eq, isNotNull, ne, sql } from "drizzle-orm";

import { assertCycleWritable } from "../lib/cycleWrites.ts";
import { db, type Transaction } from "../lib/db.ts";
import { NotFoundError, ValidationFailedError } from "../middlewares/errorHandler.ts";

export interface RankRow {
  applicationId: string;
  name: string;
  preference: number | null;
  reads: number;
  place: number | null;
  score: number | null;
  contributions: Array<{
    reviewId: string;
    version: number;
    score: number;
    criteria: Array<{ name: string; score: number; weight: number; min: number; max: number }>;
  }>;
}
export interface RankingResult {
  requiredReads: number;
  remainingApplications: number;
  remainingReads: number;
  rows: RankRow[];
  snapshots: Array<{ id: string; savedAt: string; requiredReads: number; rows: RankRow[] }>;
}
export function validateReadTarget(n: number) {
  if (!Number.isInteger(n) || n < 0 || n > 100)
    throw new ValidationFailedError("Choose a whole number of reads from 0 to 100.");
}

function signals(a: RankRow, b: RankRow) {
  return (
    (b.score ?? -1) - (a.score ?? -1) ||
    b.reads - a.reads ||
    (a.preference ?? Number.MAX_SAFE_INTEGER) - (b.preference ?? Number.MAX_SAFE_INTEGER)
  );
}
function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function rankRows(rows: RankRow[], requiredReads: number) {
  let remainingApplications = 0;
  let remainingReads = 0;
  for (const row of rows) {
    row.reads = row.contributions.length;
    const missing = Math.max(0, requiredReads - row.reads);
    if (missing) remainingApplications++;
    remainingReads += missing;
    // Average integer hundredths so half-cent ties round consistently.
    row.score = row.reads
      ? Math.round(
          row.contributions.reduce((sum, r) => sum + Math.round(r.score * 100), 0) / row.reads,
        ) / 100
      : null;
  }
  rows.sort(
    (a, b) => signals(a, b) || compare(a.name, b.name) || compare(a.applicationId, b.applicationId),
  );
  rows.forEach((row, i) => {
    const prev = rows[i - 1];
    row.place = prev && signals(prev, row) === 0 ? prev.place : i + 1;
  });
  return { rows, requiredReads, remainingApplications, remainingReads };
}

export interface RankingScope {
  cycleId: string;
  teamId: string;
  actor: string;
}
type Tx = Transaction;
async function openingFor(tx: Tx, { cycleId, teamId }: RankingScope, writing: boolean) {
  const [o] = await tx
    .select({
      id: recruitmentOpening.id,
      target: recruitmentOpening.minimumReviews,
      status: recruitmentCycle.status,
    })
    .from(recruitmentOpening)
    .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
    .where(and(eq(recruitmentOpening.teamId, teamId), eq(recruitmentOpening.cycleId, cycleId)));
  if (!o) throw new NotFoundError();
  if (writing) assertCycleWritable(o);
  return o;
}
async function calculate(tx: Tx, scope: RankingScope, openingId: string, target: number) {
  const eligible = and(
    eq(application.openingId, openingId),
    eq(application.teamId, scope.teamId),
    isNotNull(application.submittedAt),
    ne(application.status, "draft"),
    ne(application.status, "withdrawn"),
  );
  const people = await tx
    .select({
      applicationId: application.id,
      name: user.name,
      preference: application.preferenceRank,
    })
    .from(application)
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .innerJoin(user, eq(user.id, candidateProfile.userId))
    .where(and(eligible, eq(candidateProfile.cycleId, scope.cycleId)));
  const rows = new Map<string, RankRow>();
  for (const person of people)
    rows.set(person.applicationId, {
      ...person,
      name: person.name ?? "Applicant",
      reads: 0,
      score: null,
      place: null,
      contributions: [],
    });
  // v1 normalized each dimension before rounding. Modern weights are relative.
  const points = await tx
    .select({
      applicationId: application.id,
      reviewId: review.id,
      version: rubric.version,
      name: rubricCriterion.name,
      weight: rubricCriterion.weight,
      min: rubricCriterion.minimumScore,
      max: rubricCriterion.maximumScore,
      score: reviewScore.score,
      cents: sql<number>`round(10000::numeric * (${reviewScore.score}::numeric - ${rubricCriterion.minimumScore}) * ${rubricCriterion.weight} / nullif((${rubricCriterion.maximumScore}::numeric - ${rubricCriterion.minimumScore}) * sum(${rubricCriterion.weight}) over(partition by ${review.id}),0))::int`,
    })
    .from(application)
    .innerJoin(review, eq(review.applicationId, application.id))
    .innerJoin(reviewAssignment, eq(reviewAssignment.id, review.assignmentId))
    .innerJoin(rubric, eq(rubric.id, review.rubricId))
    .innerJoin(reviewScore, eq(reviewScore.reviewId, review.id))
    .innerJoin(rubricCriterion, eq(rubricCriterion.id, reviewScore.criterionId))
    .where(
      and(
        eligible,
        eq(rubric.openingId, openingId),
        eq(review.status, "submitted"),
        ne(reviewAssignment.status, "cancelled"),
        ne(reviewAssignment.status, "conflicted"),
      ),
    )
    .orderBy(asc(review.id), asc(rubricCriterion.position));
  for (const p of points) {
    const row = rows.get(p.applicationId);
    if (!row || p.cents == null) continue;
    let entry = row.contributions.at(-1);
    if (entry?.reviewId !== p.reviewId) {
      entry = { reviewId: p.reviewId, version: p.version, score: 0, criteria: [] };
      row.contributions.push(entry);
    }
    entry.criteria.push({
      name: p.name,
      weight: Number(p.weight),
      min: p.min,
      max: p.max,
      score: p.score,
    });
    entry.score = (Math.round(entry.score * 100) + p.cents) / 100;
  }
  return rankRows([...rows.values()], target);
}
export async function getRankings(scope: RankingScope): Promise<RankingResult> {
  return db.transaction(
    async (tx) => {
      const o = await openingFor(tx, scope, false);
      const current = await calculate(tx, scope, o.id, o.target ?? 3);
      const history = await tx
        .select()
        .from(rankingSnapshot)
        .where(eq(rankingSnapshot.openingId, o.id))
        .orderBy(desc(rankingSnapshot.savedAt));
      return {
        ...current,
        snapshots: history.map((s) => ({
          id: s.id,
          savedAt: s.savedAt.toISOString(),
          requiredReads: s.requiredReads,
          rows: s.rows,
        })),
      };
    },
    { isolationLevel: "repeatable read" },
  );
}
export async function changeRanking(scope: RankingScope, target?: number) {
  await db.transaction(
    async (tx) => {
      const o = await openingFor(tx, scope, true);
      if (target !== undefined) {
        validateReadTarget(target);
        await tx
          .update(recruitmentOpening)
          .set({ minimumReviews: target, updatedAt: new Date() })
          .where(eq(recruitmentOpening.id, o.id));
      } else {
        const result = await calculate(tx, scope, o.id, o.target ?? 3);
        await tx.insert(rankingSnapshot).values({
          openingId: o.id,
          requiredReads: result.requiredReads,
          rows: result.rows,
          savedBy: scope.actor,
        });
      }
      await tx.insert(auditEvent).values({
        actorUserId: scope.actor,
        cycleId: scope.cycleId,
        teamId: scope.teamId,
        action: target === undefined ? "ranking.saved" : "ranking.target_changed",
        subjectType: "opening",
        subjectId: o.id,
        metadataJson: { requiredReads: target ?? o.target ?? 3 },
        createdAt: new Date(),
      });
    },
    { isolationLevel: "repeatable read" },
  );
  return { ok: true };
}
