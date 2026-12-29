import {
  application,
  auditEvent,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  reviewAssignment,
  team,
  leadership,
} from "@recruit/db/schema";
import { and, asc, eq, inArray, isNotNull, ne, notExists } from "drizzle-orm";

import { db } from "../lib/db.ts";
import {
  leadershipAccess,
  boardSection,
  boardCycles,
  boardTeams,
} from "../lib/leadershipAccess.ts";
import { sandboxStanding } from "../lib/sandbox.ts";
import { NotFoundError } from "../middlewares/errorHandler.ts";

/** A board member who is viewing the test cycle as somebody else does no real work until they stop. */
async function assertBoardMember(userId: string) {
  if (!(await leadershipAccess(userId)).board || (await sandboxStanding(userId)).view)
    throw new NotFoundError();
}

function available(
  client: Pick<typeof db, "select">,
  userId: string,
  cycleId: string,
  applicationId?: string,
) {
  return client
    .select({
      applicationId: application.id,
      teamId: team.id,
      teamName: team.name,
      submittedAt: application.submittedAt,
      dueAt: recruitmentCycle.reviewClosesAt,
    })
    .from(application)
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
    .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
    .innerJoin(team, eq(team.id, recruitmentOpening.teamId))
    .where(
      and(
        eq(candidateProfile.cycleId, cycleId),
        eq(recruitmentCycle.id, cycleId),
        eq(application.teamId, team.id),
        eq(recruitmentCycle.isSandbox, false),
        inArray(team.slug, boardTeams),
        inArray(recruitmentCycle.status, [...boardCycles]),
        ne(candidateProfile.userId, userId),
        isNotNull(application.submittedAt),
        ne(application.status, "draft"),
        ne(application.status, "withdrawn"),
        applicationId ? eq(application.id, applicationId) : undefined,
        // Existing reviews stay in the personal queue. A conflict or cancellation cannot be undone here.
        notExists(
          client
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
    .orderBy(asc(team.name), asc(application.submittedAt), asc(application.id));
}

export async function boardQueue(userId: string, cycleId: string) {
  await assertBoardMember(userId);
  const rows = await available(db, userId, cycleId);
  return rows.map((r) => ({
    applicationId: r.applicationId,
    teamName: r.teamName,
    submittedAt: r.submittedAt!.toISOString(),
  }));
}

export async function startBoardReview(userId: string, cycleId: string, applicationId: string) {
  await assertBoardMember(userId);
  return db.transaction(async (tx) => {
    const [member] = await tx
      .select()
      .from(leadership)
      .where(and(eq(leadership.section, boardSection), eq(leadership.andrewId, userId)))
      .for("share");
    if (!member) throw new NotFoundError();
    const [row] = await available(tx, userId, cycleId, applicationId).for("update", {
      of: application,
    });
    if (!row) throw new NotFoundError();
    const now = new Date();
    const [created] = await tx
      .insert(reviewAssignment)
      .values({
        applicationId,
        teamId: row.teamId,
        reviewerId: userId,
        assignedBy: userId,
        boardOnly: true,
        assignedAt: now,
        dueAt: row.dueAt,
      })
      .onConflictDoNothing()
      .returning({ id: reviewAssignment.id });
    if (!created) throw new NotFoundError();
    await tx.insert(auditEvent).values({
      actorUserId: userId,
      cycleId,
      teamId: row.teamId,
      action: "assignment.board_started",
      subjectType: "review_assignment",
      subjectId: created.id,
      metadataJson: { applicationId },
      createdAt: now,
    });
    return { assignmentId: created.id };
  });
}
