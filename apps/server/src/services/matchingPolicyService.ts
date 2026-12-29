import type { AppAbility } from "@recruit/access-control";
import {
  type MatchingPolicy,
  matchingPolicyProblems,
  NO_MATCHING_POLICY,
  normalizeMatchingPolicy,
} from "@recruit/common";
import { auditEvent, recruitmentCycle, recruitmentOpening } from "@recruit/db/schema";
import { and, eq } from "drizzle-orm";

import { assertCan } from "../lib/authorize.ts";
import { assertCycleWritable } from "../lib/cycleWrites.ts";
import { db } from "../lib/db.ts";
import { cycleNow } from "../lib/sandbox.ts";
import { NotFoundError, ValidationFailedError } from "../middlewares/errorHandler.ts";
import { validateReadTarget } from "./rankingService.ts";

export const DEFAULT_READS = 3;

export interface MatchingSettings {
  /** Reads each application should get. Shared with the rankings page. */
  reads: number;
  policy: MatchingPolicy;
}

export interface MatchingView extends MatchingSettings {
  /** The cycle's review deadline. No finish-by date may be later. */
  reviewClosesAt: string | null;
}

interface Scope {
  ability: AppAbility;
  actorId: string;
  cycleId: string;
  teamId: string;
}

/**
 * The stored policy. Only `saveMatching` writes the column, and it validates
 * first.
 *
 * Normalized again on the way out because `jsonb` does not keep the order of
 * an object's keys, and comparing or hashing a policy needs a fixed one.
 */
export function storedPolicy(json: unknown): MatchingPolicy {
  return json === null ? NO_MATCHING_POLICY : normalizeMatchingPolicy(json as MatchingPolicy);
}

/**
 * Asks for `update`, not `read`. Question editors and reviewers can read their
 * committee's opening, and neither should see how a director groups reviewers.
 */
function assertScope({ ability, cycleId, teamId }: Scope, { isSandbox }: { isSandbox: boolean }) {
  assertCan(ability, "update", "RecruitmentOpening", { teamId, cycleId, isSandbox });
}

function openingRow(tx: Pick<typeof db, "select">, { cycleId, teamId }: Scope) {
  return tx
    .select({
      id: recruitmentOpening.id,
      reads: recruitmentOpening.minimumReviews,
      policy: recruitmentOpening.matchingPolicyJson,
      status: recruitmentCycle.status,
      deadline: recruitmentCycle.reviewClosesAt,
      isSandbox: recruitmentOpening.isSandbox,
      clockOffsetSeconds: recruitmentCycle.clockOffsetSeconds,
    })
    .from(recruitmentOpening)
    .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
    .where(and(eq(recruitmentOpening.teamId, teamId), eq(recruitmentOpening.cycleId, cycleId)));
}

export async function readMatching(scope: Scope): Promise<MatchingView> {
  const [row] = await openingRow(db, scope);
  if (!row) throw new NotFoundError();
  assertScope(scope, row);
  return {
    reads: row.reads ?? DEFAULT_READS,
    policy: storedPolicy(row.policy),
    reviewClosesAt: row.deadline?.toISOString() ?? null,
  };
}

export async function saveMatching(scope: Scope, input: MatchingSettings): Promise<MatchingView> {
  return db.transaction(async (tx) => {
    const [row] = await openingRow(tx, scope).for("update", { of: recruitmentOpening });
    if (!row) throw new NotFoundError();
    assertScope(scope, row);
    validateReadTarget(input.reads);
    const policy = normalizeMatchingPolicy(input.policy);
    assertCycleWritable(row);
    const now = new Date();
    const problems = matchingPolicyProblems(policy, {
      reads: input.reads,
      deadline: row.deadline,
      now: cycleNow(row, now),
    });
    if (problems.length) throw new ValidationFailedError(problems.join(" "));

    const before = { reads: row.reads ?? DEFAULT_READS, policy: storedPolicy(row.policy) };
    const after = { reads: input.reads, policy };
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      await tx
        .update(recruitmentOpening)
        .set({ minimumReviews: input.reads, matchingPolicyJson: policy, updatedAt: now })
        .where(eq(recruitmentOpening.id, row.id));
      await tx.insert(auditEvent).values({
        actorUserId: scope.actorId,
        cycleId: scope.cycleId,
        teamId: scope.teamId,
        action: "opening.matching_policy_changed",
        subjectType: "opening",
        subjectId: row.id,
        metadataJson: { before, after },
        createdAt: now,
      });
    }
    return { ...after, reviewClosesAt: row.deadline?.toISOString() ?? null };
  });
}
