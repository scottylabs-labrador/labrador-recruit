import { createHash, randomUUID } from "node:crypto";

import { type AppAbility, drizzleWhere } from "@recruit/access-control";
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
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
} from "../middlewares/errorHandler.ts";

export interface DistributionInput {
  reviewerIds: string[];
  /** Omit for a preview. Confirm with the exact token returned by that preview. */
  token?: string;
}
export interface DistributionResult {
  token: string;
  applied: boolean;
  target: number;
  applications: number;
  unfilled: number;
  shortApplications: number;
  loads: { reviewerId: string; existing: number; added: number }[];
  additions: { applicationId: string; reviewerId: string }[];
}
function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// Stable randomized ties let us reproduce a preview without saving draft assignments.
export function planDistribution(
  seed: string,
  target: number,
  reviewerIds: string[],
  applications: { applicationId: string; applicantId: string }[],
  existing: { applicationId: string; reviewerId: string; status: string }[],
) {
  const loads = reviewerIds.map((reviewerId) => ({ reviewerId, existing: 0, added: 0 }));
  const reviewers = new Map(loads.map((r) => [r.reviewerId, r]));
  const remaining = new Map(
    applications.map((a) => [
      a.applicationId,
      {
        applicationId: a.applicationId,
        blocked: new Set([a.applicantId]),
        needed: target,
        tie: digest([seed, a.applicationId]),
      },
    ]),
  );
  for (const row of existing) {
    if (row.status === "cancelled") continue;
    const app = remaining.get(row.applicationId);
    app?.blocked.add(row.reviewerId);
    if (row.status === "conflicted") continue;
    if (app) app.needed--;
    const reviewer = reviewers.get(row.reviewerId);
    if (reviewer) reviewer.existing++;
  }
  const additions: DistributionResult["additions"] = [];
  let unfilled = 0;
  let shortApplications = 0;
  const queue = [...remaining.values()]
    .filter((a) => a.needed > 0)
    .map((a) => ({
      ...a,
      eligible: loads.filter((r) => !a.blocked.has(r.reviewerId)),
    }));
  // Applications with the fewest available reviewers take priority.
  queue.sort((a, b) => a.eligible.length - b.eligible.length || a.tie.localeCompare(b.tie));
  for (const { applicationId, needed, eligible } of queue) {
    const choices = eligible.map((r) => ({
      r,
      load: r.existing + r.added,
      tie: digest([seed, applicationId, r.reviewerId]),
    }));
    choices.sort((a, b) => a.load - b.load || a.tie.localeCompare(b.tie));
    for (const { r } of choices.slice(0, needed)) {
      r.added++;
      additions.push({ applicationId, reviewerId: r.reviewerId });
    }
    if (needed > choices.length) {
      shortApplications++;
      unfilled += needed - choices.length;
    }
  }
  return {
    target,
    applications: applications.length,
    loads,
    unfilled,
    shortApplications,
    additions,
  };
}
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
  const ids = [...new Set(input.reviewerIds.map((id) => id.trim().toLowerCase()))].sort();
  if (!ids.length || ids.length > 200 || ids.some((id) => !id || id.length > 100))
    throw new ValidationFailedError("Enter between 1 and 200 reviewer Andrew IDs.");
  const seed = input.token?.split(".")[0] ?? randomUUID();
  if (seed.length !== 36) throw new ValidationFailedError("Preview assignments again.");
  return db.transaction(async (tx) => {
    const [opening] = await tx
      .select({
        id: recruitmentOpening.id,
        target: recruitmentOpening.minimumReviews,
        deadline: recruitmentCycle.reviewClosesAt,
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
    if (opening.deadline && opening.deadline <= now)
      throw new ConflictError("The review deadline has passed.");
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
    const plan = planDistribution(seed, opening.target ?? 3, ids, applications, existing);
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
            dueAt: opening.deadline,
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
    return { ...plan, token, applied: true };
  });
}
