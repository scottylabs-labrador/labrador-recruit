import type { AppAbility } from "@recruit/access-control";
import { drizzleWhere } from "@recruit/access-control";
import {
  application,
  auditEvent,
  candidateProfile,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
  reviewAssignment,
  rubric,
  rubricCriterion,
  user,
} from "@recruit/db/schema";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { assertCan } from "../lib/authorize.ts";
import { db } from "../lib/db.ts";
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
} from "../middlewares/errorHandler.ts";

export interface AssignReviewerInput {
  reviewerId: string;
  criteria: string[];
}

export async function assignReviewer(
  ability: AppAbility,
  actorId: string,
  cycleId: string,
  teamId: string,
  applicationId: string,
  input: AssignReviewerInput,
): Promise<{ assignmentId: string }> {
  assertCan(ability, "assign", "ReviewAssignment", { teamId });
  assertCan(ability, "grant", "PermissionGrant", { teamId, role: "reviewer" });
  const reviewerId = input.reviewerId.trim().toLowerCase();
  if (!reviewerId || reviewerId.length > 100)
    throw new ValidationFailedError("Enter a reviewer Andrew ID.");
  const visible = drizzleWhere(ability, "read", "Application", application);
  const rubricAccess = drizzleWhere(ability, "read", "Rubric", rubric);
  return await db.transaction(async (tx) => {
    // Lock the opening and application together. Two directors assigning the first
    // reviewers concurrently must agree on one published rubric.
    const [row] = await tx
      .select({
        applicantId: candidateProfile.userId,
        openingId: application.openingId,
        deadline: recruitmentCycle.reviewClosesAt,
      })
      .from(application)
      .innerJoin(candidateProfile, eq(application.candidateProfileId, candidateProfile.id))
      .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
      .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
      .where(
        and(
          visible,
          eq(application.id, applicationId),
          eq(application.teamId, teamId),
          eq(recruitmentCycle.id, cycleId),
          eq(candidateProfile.cycleId, cycleId),
          isNotNull(application.submittedAt),
          inArray(application.status, ["submitted", "under_review"]),
          inArray(recruitmentCycle.status, ["open", "closed", "reviewing"]),
        ),
      )
      .for("update");
    if (!row) throw new NotFoundError();
    const now = new Date();
    if (row.deadline && row.deadline <= now)
      throw new ConflictError("The review deadline has passed.");
    if (row.applicantId === reviewerId)
      throw new ConflictError("Applicants cannot review their own applications.");
    const [recipient] = await tx.select({ id: user.id }).from(user).where(eq(user.id, reviewerId));
    if (!recipient)
      throw new ValidationFailedError(
        "Ask the reviewer to sign in first, then check the Andrew ID.",
      );
    const [assignment] = await tx
      .insert(reviewAssignment)
      .values({
        applicationId,
        teamId,
        reviewerId,
        assignedBy: actorId,
        assignedAt: now,
        dueAt: row.deadline,
      })
      .onConflictDoNothing()
      .returning({ id: reviewAssignment.id });
    if (!assignment)
      throw new ConflictError("An assignment or conflict already exists for this reviewer.");
    const audit = { actorUserId: actorId, teamId, cycleId, createdAt: now };
    const versions = await tx
      .select({ status: rubric.status, version: rubric.version })
      .from(rubric)
      .where(and(rubricAccess, eq(rubric.openingId, row.openingId)))
      .orderBy(desc(rubric.version));
    if (!versions.some((version) => version.status !== "draft")) {
      assertCan(ability, "create", "Rubric", { teamId });
      const names = input.criteria.map((name) => name.trim());
      if (
        !names.length ||
        names.length > 12 ||
        names.some((name) => !name || name.length > 100) ||
        new Set(names.map((name) => name.toLowerCase())).size !== names.length
      )
        throw new ValidationFailedError(
          "Enter 1 to 12 distinct rubric criteria, each up to 100 characters.",
        );
      const [created] = await tx
        .insert(rubric)
        .values({
          openingId: row.openingId,
          teamId,
          version: (versions[0]?.version ?? 0) + 1,
          status: "active",
          createdBy: actorId,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: rubric.id });
      await tx.insert(rubricCriterion).values(
        names.map((name, index) => ({
          rubricId: created!.id,
          name,
          position: index + 1,
          minimumScore: 1,
          maximumScore: 5,
        })),
      );
      await tx.insert(auditEvent).values({
        ...audit,
        action: "rubric.created",
        subjectType: "rubric",
        subjectId: created!.id,
        metadataJson: { criteria: names.length },
      });
    }
    const [grant] = await tx
      .select({ expiresAt: permissionGrant.expiresAt })
      .from(permissionGrant)
      .where(
        and(
          eq(permissionGrant.userId, reviewerId),
          eq(permissionGrant.role, "reviewer"),
          eq(permissionGrant.teamId, teamId),
          eq(permissionGrant.cycleId, cycleId),
          isNull(permissionGrant.revokedAt),
        ),
      )
      .for("update");
    if (grant?.expiresAt && grant.expiresAt <= now)
      throw new ConflictError(
        "Revoke the expired reviewer grant before assigning this reviewer again.",
      );
    if (!grant) {
      const [created] = await tx
        .insert(permissionGrant)
        .values({
          userId: reviewerId,
          scope: "team",
          teamId,
          cycleId,
          role: "reviewer",
          grantedBy: actorId,
          createdAt: now,
          expiresAt: row.deadline,
        })
        .returning({ id: permissionGrant.id });
      await tx.insert(auditEvent).values({
        ...audit,
        action: "grant.created",
        subjectType: "permission_grant",
        subjectId: created!.id,
        metadataJson: { role: "reviewer", userId: reviewerId },
      });
    }
    await tx.insert(auditEvent).values({
      ...audit,
      action: "assignment.created",
      subjectType: "review_assignment",
      subjectId: assignment.id,
      metadataJson: { applicationId, reviewerId },
    });
    return { assignmentId: assignment.id };
  });
}
