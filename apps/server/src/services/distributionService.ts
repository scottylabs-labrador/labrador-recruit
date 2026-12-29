import { randomUUID } from "node:crypto";

import { type AppAbility, drizzleWhere } from "@recruit/access-control";
import { reviewersIn } from "@recruit/common";
import {
  application,
  auditEvent,
  candidateProfile,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
  reviewAssignment,
  rubric,
  user,
} from "@recruit/db/schema";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { assertCan } from "../lib/authorize.ts";
import { db } from "../lib/db.ts";
import { digest, type DistributionPlan, planDistribution } from "../lib/planDistribution.ts";
import { assertSandboxRecipients, cycleNow } from "../lib/sandbox.ts";
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
} from "../middlewares/errorHandler.ts";
import { DEFAULT_READS, storedPolicy } from "./matchingPolicyService.ts";

export interface DistributionInput {
  /** Omit for a preview. Confirm with the exact token returned by that preview. */
  token?: string;
}
export interface DistributionResult extends DistributionPlan {
  token: string;
  applied: boolean;
}

/** Matches reviewers to applications, following the committee's saved settings. */
export async function distributeReviews(
  ability: AppAbility,
  actorId: string,
  cycleId: string,
  teamId: string,
  input: DistributionInput,
): Promise<DistributionResult> {
  assertCan(ability, "assign", "ReviewAssignment", { teamId });
  assertCan(ability, "grant", "PermissionGrant", { teamId, role: "reviewer" });
  const visible = drizzleWhere(ability, "read", "Application", application);
  const rubricAccess = drizzleWhere(ability, "read", "Rubric", rubric);
  const seed = input.token?.split(".")[0] ?? randomUUID();
  if (seed.length !== 36) throw new ValidationFailedError("Preview assignments again.");
  return db.transaction(async (tx) => {
    const [opening] = await tx
      .select({
        id: recruitmentOpening.id,
        target: recruitmentOpening.minimumReviews,
        policy: recruitmentOpening.matchingPolicyJson,
        deadline: recruitmentCycle.reviewClosesAt,
        isSandbox: recruitmentCycle.isSandbox,
        clockOffsetSeconds: recruitmentCycle.clockOffsetSeconds,
      })
      .from(recruitmentOpening)
      .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
      .where(
        and(
          eq(recruitmentOpening.teamId, teamId),
          eq(recruitmentOpening.cycleId, cycleId),
          inArray(recruitmentCycle.status, ["open", "closed", "reviewing"]),
        ),
      )
      .for("update");
    if (!opening) throw new NotFoundError();
    const now = new Date();
    // What the cycle's dates are judged by. `now` is what gets written down.
    const today = cycleNow(opening, now);
    if (opening.deadline && opening.deadline <= today)
      throw new ConflictError("The review deadline has passed.");
    const policy = storedPolicy(opening.policy);
    const ids = reviewersIn(policy);
    if (!ids.length)
      throw new ValidationFailedError("Add at least one reviewer and save before assigning.");
    const dueAt = policy.dueAt === null ? opening.deadline : new Date(policy.dueAt);
    if (dueAt !== null && dueAt <= today)
      throw new ConflictError("The finish-by date has passed. Choose a later one and save.");
    const [active] = await tx
      .select({ id: rubric.id })
      .from(rubric)
      .where(and(rubricAccess, eq(rubric.openingId, opening.id), eq(rubric.status, "active")));
    if (!active)
      throw new ConflictError(
        "This committee needs a published rubric before reviews can be assigned.",
      );
    const recipients = await tx.select({ id: user.id }).from(user).where(inArray(user.id, ids));
    const missing = ids.filter((id) => !recipients.some((r) => r.id === id));
    if (missing.length)
      throw new ValidationFailedError(
        "Check these Andrew IDs and ask each reviewer to sign in first: " + missing.join(", "),
      );
    await assertSandboxRecipients(tx, opening, ids, now);
    const applications = await tx
      .select({ applicationId: application.id, applicantId: candidateProfile.userId })
      .from(application)
      .innerJoin(candidateProfile, eq(application.candidateProfileId, candidateProfile.id))
      .where(
        and(
          visible,
          eq(application.openingId, opening.id),
          eq(application.teamId, teamId),
          eq(candidateProfile.cycleId, cycleId),
          isNotNull(application.submittedAt),
          inArray(application.status, ["submitted", "under_review"]),
        ),
      )
      .orderBy(application.id)
      .for("update");
    const existing = await tx
      .select({
        applicationId: reviewAssignment.applicationId,
        reviewerId: reviewAssignment.reviewerId,
        status: reviewAssignment.status,
      })
      .from(reviewAssignment)
      .innerJoin(application, eq(reviewAssignment.applicationId, application.id))
      .where(
        and(visible, eq(application.openingId, opening.id), eq(reviewAssignment.teamId, teamId)),
      )
      .orderBy(reviewAssignment.id)
      .for("update");
    const plan = planDistribution(
      seed,
      opening.target ?? DEFAULT_READS,
      policy,
      applications,
      existing,
    );
    const grants = await tx
      .select({ id: permissionGrant.userId, expiresAt: permissionGrant.expiresAt })
      .from(permissionGrant)
      .where(
        and(
          inArray(permissionGrant.userId, ids),
          eq(permissionGrant.role, "reviewer"),
          eq(permissionGrant.teamId, teamId),
          eq(permissionGrant.cycleId, cycleId),
          isNull(permissionGrant.revokedAt),
        ),
      )
      .orderBy(permissionGrant.userId)
      .for("update");
    if (grants.some((g) => g.expiresAt && g.expiresAt <= now))
      throw new ConflictError("Revoke expired reviewer grants before assigning reviews.");
    const token =
      seed +
      "." +
      digest([
        seed,
        actorId,
        cycleId,
        teamId,
        opening,
        active,
        applications,
        existing,
        grants,
        plan,
      ]);
    if (input.token === undefined) return { ...plan, token, applied: false };
    if (input.token !== token)
      throw new ConflictError("Assignments or settings changed. Preview again before confirming.");
    const audit = { actorUserId: actorId, cycleId, teamId, createdAt: now };
    const needed = plan.loads.filter((r) => r.added && !grants.some((g) => g.id === r.reviewerId));
    if (needed.length) {
      const created = await tx
        .insert(permissionGrant)
        .values(
          needed.map((r) => ({
            userId: r.reviewerId,
            role: "reviewer" as const,
            scope: "team" as const,
            teamId,
            cycleId,
            grantedBy: actorId,
            createdAt: now,
            expiresAt: opening.deadline,
          })),
        )
        .returning({ id: permissionGrant.id, userId: permissionGrant.userId });
      await tx.insert(auditEvent).values(
        created.map((g) => ({
          ...audit,
          action: "grant.created" as const,
          subjectType: "permission_grant" as const,
          subjectId: g.id,
          metadataJson: { role: "reviewer", userId: g.userId },
        })),
      );
    }
    for (let i = 0; i < plan.additions.length; i += 500) {
      const batch = plan.additions.slice(i, i + 500);
      const assignments = await tx
        .insert(reviewAssignment)
        .values(
          batch.map((row) => ({
            ...row,
            teamId,
            assignedBy: actorId,
            assignedAt: now,
            dueAt,
          })),
        )
        .onConflictDoNothing()
        .returning({
          id: reviewAssignment.id,
          reviewerId: reviewAssignment.reviewerId,
          applicationId: reviewAssignment.applicationId,
        });
      if (assignments.length !== batch.length)
        throw new ConflictError("Assignments changed. Preview again.");
      await tx.insert(auditEvent).values(
        assignments.map(({ id, ...metadataJson }) => ({
          ...audit,
          action: "assignment.created" as const,
          subjectType: "review_assignment" as const,
          subjectId: id,
          metadataJson,
        })),
      );
    }
    await tx.insert(auditEvent).values({
      ...audit,
      action: "distribution.applied",
      subjectType: "opening",
      subjectId: opening.id,
      metadataJson: {
        policyDigest: digest(policy),
        reads: plan.target,
        applications: plan.applications,
        assigned: plan.additions.length,
        unfilled: plan.unfilled,
      },
    });
    return { ...plan, token, applied: true };
  });
}
