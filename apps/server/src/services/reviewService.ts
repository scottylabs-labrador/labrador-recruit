import type { AppAbility } from "@recruit/access-control";
import { drizzleWhere, NotPermittedError } from "@recruit/access-control";
import type {
  AnswerMap,
  QuestionConfig,
  QuestionDefinition,
  VisibilityRule,
} from "@recruit/common";
import {
  answer,
  application,
  auditEvent,
  candidateProfile,
  form,
  formResponse,
  formVersion,
  question,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  reviewScore,
  rubric,
  rubricCriterion,
  team,
} from "@recruit/db/schema";
import { and, asc, desc, eq, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { PgTableWithColumns, TableConfig } from "drizzle-orm/pg-core";

import { assertCan } from "../lib/authorize.ts";
import { db } from "../lib/db.ts";
import { cycleNow } from "../lib/sandbox.ts";
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
} from "../middlewares/errorHandler.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReviewScoreInput {
  criterionId: string;
  score: number;
}

export interface SaveReviewInput {
  scores: ReviewScoreInput[];
  recommendation: "strong_yes" | "yes" | "unsure" | "no" | "strong_no" | null;
  confidence: "high" | "medium" | "low" | null;
  comments: string | null;
}

export interface ReviewAssignmentSummary {
  assignmentId: string;
  teamName: string;
  status: "assigned" | "in_progress" | "submitted";
  assignedAt: string;
  dueAt: string | null;
  applicationStatus: string;
  ranking: { rubricVersion: number; score: string; place: number } | null;
  reviewStatus: "draft" | "submitted" | null;
}

export interface ReviewQuestionResponse {
  title: string;
  description: string | null;
  questions: QuestionDefinition[];
  answers: AnswerMap;
}

export interface ReviewAssignmentDetail {
  /** The time in this cycle, which the test cycle can change. Compare its deadlines with this. */
  now: string;
  assignmentId: string;
  teamName: string;
  submittedAt: string | null;
  responses: ReviewQuestionResponse[];
  rubric: {
    version: number;
    criteria: Array<{
      id: string;
      name: string;
      description: string | null;
      minimumScore: number;
      maximumScore: number;
      weight: string;
    }>;
  };
  review: {
    id: string;
    status: "draft" | "submitted";
    recommendation: SaveReviewInput["recommendation"];
    confidence: SaveReviewInput["confidence"];
    comments: string | null;
    submittedAt: string | null;
    scores: ReviewScoreInput[];
  } | null;
  editDeadline: string | null;
  peerReviews: Array<{
    recommendation: SaveReviewInput["recommendation"];
    confidence: SaveReviewInput["confidence"];
    comments: string | null;
    submittedAt: string;
    scores: ReviewScoreInput[];
  }>;
}

function predicate<T extends TableConfig>(
  ability: AppAbility,
  action: "read" | "create" | "update" | "readPeerReview",
  subject: "ReviewAssignment" | "Application" | "CandidateProfile" | "Review" | "Rubric",
  table: PgTableWithColumns<T>,
): SQL | undefined {
  try {
    return drizzleWhere(ability, action, subject, table);
  } catch (error) {
    if (error instanceof NotPermittedError) {
      throw new NotFoundError();
    }
    throw error;
  }
}

async function assignmentRow(
  ability: AppAbility,
  assignmentId: string,
  userId: string,
  cycleId: string,
) {
  if (!UUID.test(assignmentId)) {
    throw new NotFoundError();
  }
  const access = predicate(ability, "read", "ReviewAssignment", reviewAssignment);
  const applicationAccess = predicate(ability, "read", "Application", application);
  const profileAccess = predicate(ability, "read", "CandidateProfile", candidateProfile);
  const [row] = await db
    .select({
      boardOnly: reviewAssignment.boardOnly,
      id: reviewAssignment.id,
      applicationId: reviewAssignment.applicationId,
      reviewerId: reviewAssignment.reviewerId,
      teamId: reviewAssignment.teamId,
      status: reviewAssignment.status,
      assignedAt: reviewAssignment.assignedAt,
      dueAt: reviewAssignment.dueAt,
      cycleStatus: recruitmentCycle.status,
      reviewOpensAt: recruitmentCycle.reviewOpensAt,
      reviewClosesAt: recruitmentCycle.reviewClosesAt,
      clockOffsetSeconds: recruitmentCycle.clockOffsetSeconds,
      cycleId: recruitmentOpening.cycleId,
      teamName: team.name,
    })
    .from(reviewAssignment)
    .innerJoin(application, eq(application.id, reviewAssignment.applicationId))
    .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
    .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .innerJoin(team, eq(team.id, reviewAssignment.teamId))
    .where(
      and(
        access,
        applicationAccess,
        profileAccess,
        eq(reviewAssignment.id, assignmentId),
        ne(reviewAssignment.status, "cancelled"),
        ne(reviewAssignment.status, "conflicted"),
        isNotNull(application.submittedAt),
        eq(candidateProfile.cycleId, recruitmentOpening.cycleId),
        eq(recruitmentOpening.cycleId, cycleId),
        eq(reviewAssignment.reviewerId, userId),
        ne(candidateProfile.userId, userId),
      ),
    );
  if (!row) {
    throw new NotFoundError();
  }
  return row;
}

async function readableApplication(ability: AppAbility, applicationId: string) {
  const access = predicate(ability, "read", "Application", application);
  const profileAccess = predicate(ability, "read", "CandidateProfile", candidateProfile);
  const [row] = await db
    .select({
      id: application.id,
      teamId: application.teamId,
      openingId: application.openingId,
      candidateProfileId: application.candidateProfileId,
      submittedAt: application.submittedAt,
      applicantId: candidateProfile.userId,
      cycleId: candidateProfile.cycleId,
    })
    .from(application)
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .where(and(access, profileAccess, eq(application.id, applicationId)));
  if (!row || row.submittedAt === null) {
    throw new NotFoundError();
  }
  return row;
}

function responseVisibility(ability: AppAbility) {
  const applicationAccess = predicate(ability, "read", "Application", application);
  const profileAccess = predicate(ability, "read", "CandidateProfile", candidateProfile);
  return or(
    and(isNotNull(formResponse.applicationId), applicationAccess),
    and(isNotNull(formResponse.candidateProfileId), profileAccess),
  );
}

async function responseFor(
  ability: AppAbility,
  responseId: string,
): Promise<ReviewQuestionResponse | null> {
  const access = responseVisibility(ability);
  const [response] = await db
    .select({
      formTitle: form.title,
      formDescription: form.description,
      versionId: formVersion.id,
      status: formResponse.status,
    })
    .from(formResponse)
    .innerJoin(formVersion, eq(formVersion.id, formResponse.formVersionId))
    .innerJoin(form, eq(form.id, formVersion.formId))
    .leftJoin(application, eq(application.id, formResponse.applicationId))
    .leftJoin(candidateProfile, eq(candidateProfile.id, formResponse.candidateProfileId))
    .where(and(access, eq(formResponse.id, responseId)));
  if (!response || response.status !== "submitted") {
    return null;
  }
  const questions = await db
    .select({
      questionKey: question.questionKey,
      type: question.type,
      label: question.label,
      description: question.description,
      required: question.required,
      position: question.position,
      configJson: question.configJson,
      visibilityRuleJson: question.visibilityRuleJson,
    })
    .from(question)
    .where(eq(question.formVersionId, response.versionId))
    .orderBy(asc(question.position));
  const answers = await db
    .select({
      questionKey: question.questionKey,
      value: answer.valueJsonb,
    })
    .from(answer)
    .innerJoin(formResponse, eq(formResponse.id, answer.formResponseId))
    .innerJoin(question, eq(question.id, answer.questionId))
    .leftJoin(application, eq(application.id, formResponse.applicationId))
    .leftJoin(candidateProfile, eq(candidateProfile.id, formResponse.candidateProfileId))
    .where(
      and(
        access,
        eq(answer.formResponseId, responseId),
        eq(answer.formVersionId, response.versionId),
      ),
    );
  const answerMap: AnswerMap = {};
  for (const row of answers) {
    answerMap[row.questionKey] = row.value as AnswerMap[string];
  }
  return {
    title: response.formTitle,
    description: response.formDescription,
    questions: questions.map((item) => ({
      questionKey: item.questionKey,
      type: item.type,
      label: item.label,
      description: item.description,
      required: item.required,
      position: item.position,
      config: (item.configJson as QuestionConfig | null) ?? null,
      visibilityRule: (item.visibilityRuleJson as VisibilityRule | null) ?? null,
    })),
    answers: answerMap,
  };
}

async function reviewScores(
  ability: AppAbility,
  reviewId: string,
  action: "read" | "readPeerReview",
): Promise<ReviewScoreInput[]> {
  const access = predicate(ability, action, "Review", review);
  return await db
    .select({ criterionId: reviewScore.criterionId, score: reviewScore.score })
    .from(reviewScore)
    .innerJoin(review, eq(review.id, reviewScore.reviewId))
    .where(and(access, eq(reviewScore.reviewId, reviewId)));
}

async function ownReview(ability: AppAbility, assignmentId: string) {
  const access = predicate(ability, "read", "Review", review);
  const [row] = await db
    .select()
    .from(review)
    .where(and(access, eq(review.assignmentId, assignmentId)));
  return row ?? null;
}

async function rubricForApplication(
  ability: AppAbility,
  applicationRow: Awaited<ReturnType<typeof readableApplication>>,
  rubricId?: string,
) {
  const access = predicate(ability, "read", "Rubric", rubric);
  const [row] = await db
    .select({
      id: rubric.id,
      openingId: rubric.openingId,
      teamId: rubric.teamId,
      version: rubric.version,
      status: rubric.status,
    })
    .from(rubric)
    .where(
      and(
        access,
        eq(rubric.openingId, applicationRow.openingId),
        eq(rubric.teamId, applicationRow.teamId),
        ne(rubric.status, "draft"),
        rubricId ? eq(rubric.id, rubricId) : undefined,
      ),
    )
    .orderBy(desc(rubric.version));
  if (!row) {
    if (rubricId) throw new NotFoundError();
    throw new ConflictError("This committee has not published a review rubric yet.");
  }
  return row;
}

async function loadCriteria(ability: AppAbility, rubricId: string) {
  const access = predicate(ability, "read", "Rubric", rubric);
  return await db
    .select({
      id: rubricCriterion.id,
      name: rubricCriterion.name,
      description: rubricCriterion.description,
      minimumScore: rubricCriterion.minimumScore,
      maximumScore: rubricCriterion.maximumScore,
      weight: rubricCriterion.weight,
      position: rubricCriterion.position,
    })
    .from(rubricCriterion)
    .innerJoin(rubric, eq(rubric.id, rubricCriterion.rubricId))
    .where(and(access, eq(rubricCriterion.rubricId, rubricId)))
    .orderBy(asc(rubricCriterion.position));
}

async function responsesFor(
  ability: AppAbility,
  applicationRow: Awaited<ReturnType<typeof readableApplication>>,
) {
  const applicationAccess = predicate(ability, "read", "Application", application);
  const profileAccess = predicate(ability, "read", "CandidateProfile", candidateProfile);
  const rows = await db
    .select({ id: formResponse.id })
    .from(formResponse)
    .innerJoin(formVersion, eq(formVersion.id, formResponse.formVersionId))
    .innerJoin(form, eq(form.id, formVersion.formId))
    .leftJoin(application, eq(application.id, formResponse.applicationId))
    .leftJoin(candidateProfile, eq(candidateProfile.id, formResponse.candidateProfileId))
    .where(
      and(
        eq(formResponse.status, "submitted"),
        eq(formResponse.applicationId, applicationRow.id),
        applicationAccess,
        eq(form.kind, "committee"),
        eq(form.openingId, applicationRow.openingId),
      ),
    );
  const [common] = await db
    .select({ id: formResponse.id })
    .from(formResponse)
    .innerJoin(formVersion, eq(formVersion.id, formResponse.formVersionId))
    .innerJoin(form, eq(form.id, formVersion.formId))
    .leftJoin(application, eq(application.id, formResponse.applicationId))
    .leftJoin(candidateProfile, eq(candidateProfile.id, formResponse.candidateProfileId))
    .where(
      and(
        eq(formResponse.status, "submitted"),
        eq(formResponse.candidateProfileId, applicationRow.candidateProfileId),
        profileAccess,
        eq(form.kind, "common"),
        eq(form.cycleId, applicationRow.cycleId),
      ),
    );
  const results = await Promise.all([
    ...rows.map((row) => responseFor(ability, row.id)),
    common ? responseFor(ability, common.id) : null,
  ]);
  return results.filter((item): item is ReviewQuestionResponse => item !== null);
}

function assertReviewWindow(
  cycle: { status: string; reviewOpensAt: Date | null; reviewClosesAt: Date | null },
  now: Date,
) {
  if (cycle.status !== "reviewing") {
    throw new ConflictError("This recruitment cycle is not accepting reviews.");
  }
  if (cycle.reviewOpensAt && cycle.reviewOpensAt > now) {
    throw new ConflictError("The review period has not opened yet.");
  }
  if (cycle.reviewClosesAt && cycle.reviewClosesAt <= now) {
    throw new ConflictError("The review deadline has passed.");
  }
}

function validateInput(
  input: SaveReviewInput,
  criteria: Awaited<ReturnType<typeof loadCriteria>>,
  final: boolean,
) {
  const errors: Array<{ field: string; message: string }> = [];
  const criterionById = new Map(criteria.map((item) => [item.id, item]));
  const seen = new Set<string>();
  for (const item of input.scores) {
    const criterion = criterionById.get(item.criterionId);
    if (!criterion) {
      errors.push({
        field: "scores",
        message: "A score references a criterion outside this rubric.",
      });
    } else if (seen.has(item.criterionId)) {
      errors.push({
        field: `scores.${item.criterionId}`,
        message: "A criterion may be scored once.",
      });
    } else if (
      !Number.isInteger(item.score) ||
      item.score < criterion.minimumScore ||
      item.score > criterion.maximumScore
    ) {
      errors.push({
        field: `scores.${item.criterionId}`,
        message: `Score must be from ${criterion.minimumScore} to ${criterion.maximumScore}.`,
      });
    }
    seen.add(item.criterionId);
  }
  if (final && seen.size !== criteria.length) {
    for (const item of criteria) {
      if (!seen.has(item.id)) {
        errors.push({ field: `scores.${item.id}`, message: "A score is required." });
      }
    }
  }
  if (final && !input.recommendation) {
    errors.push({ field: "recommendation", message: "Choose a recommendation." });
  }
  if (final && !input.confidence) {
    errors.push({ field: "confidence", message: "Choose your confidence." });
  }
  if (input.comments !== null && input.comments.length > 10000) {
    errors.push({ field: "comments", message: "Comments must be 10,000 characters or fewer." });
  }
  if (errors.length > 0) {
    throw new ValidationFailedError("Review could not be saved.", errors);
  }
}

export const reviewService = {
  listAssignments: async (
    ability: AppAbility,
    userId: string,
    cycleId: string,
  ): Promise<ReviewAssignmentSummary[]> => {
    const access = predicate(ability, "read", "ReviewAssignment", reviewAssignment);
    const applicationAccess = predicate(ability, "read", "Application", application);
    const profileAccess = predicate(ability, "read", "CandidateProfile", candidateProfile);
    const ownReviewAccess = predicate(ability, "read", "Review", review);
    const rows = await db
      .select({
        assignmentId: reviewAssignment.id,
        teamName: team.name,
        status: reviewAssignment.status,
        assignedAt: reviewAssignment.assignedAt,
        dueAt: reviewAssignment.dueAt,
        applicationStatus: application.status,
      })
      .from(reviewAssignment)
      .innerJoin(application, eq(application.id, reviewAssignment.applicationId))
      .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
      .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
      .innerJoin(team, eq(team.id, reviewAssignment.teamId))
      .where(
        and(
          access,
          applicationAccess,
          profileAccess,
          ne(reviewAssignment.status, "cancelled"),
          ne(reviewAssignment.status, "conflicted"),
          isNotNull(application.submittedAt),
          eq(candidateProfile.cycleId, recruitmentOpening.cycleId),
          eq(recruitmentOpening.cycleId, cycleId),
          eq(reviewAssignment.reviewerId, userId),
          ne(candidateProfile.userId, userId),
        ),
      )
      // Oldest assignment first is the stable queue order promised to reviewers.
      .orderBy(asc(reviewAssignment.assignedAt), asc(reviewAssignment.id));
    if (rows.length === 0) return [];
    // Rank only visible, submitted assessments by this reviewer. PostgreSQL
    // numeric keeps decimal weights exact. Equal displayed scores share a rank.
    const rubricAccess = predicate(ability, "read", "Rubric", rubric);
    const weighted = sql`round(sum(${reviewScore.score} * ${rubricCriterion.weight}) / nullif(sum(${rubricCriterion.weight}), 0), 2)`;
    const ranked = await db
      .select({
        assignmentId: review.assignmentId,
        rubricVersion: rubric.version,
        score: sql<string>`${weighted}::text`,
        place: sql<number>`rank() over (partition by ${review.teamId}, ${review.rubricId} order by ${weighted} desc)::int`,
      })
      .from(review)
      .innerJoin(rubric, eq(rubric.id, review.rubricId))
      .innerJoin(rubricCriterion, eq(rubricCriterion.rubricId, rubric.id))
      .innerJoin(
        reviewScore,
        and(eq(reviewScore.reviewId, review.id), eq(reviewScore.criterionId, rubricCriterion.id)),
      )
      .where(
        and(
          ownReviewAccess,
          rubricAccess,
          eq(review.reviewerId, userId),
          eq(review.status, "submitted"),
          inArray(
            review.assignmentId,
            rows.map((row) => row.assignmentId),
          ),
        ),
      )
      .groupBy(review.assignmentId, review.teamId, review.rubricId, rubric.version)
      .having(sql`sum(${rubricCriterion.weight}) > 0`);
    const ranks = new Map(ranked.map(({ assignmentId, ...ranking }) => [assignmentId, ranking]));
    const summaries: ReviewAssignmentSummary[] = [];
    for (const row of rows) {
      const [own] = await db
        .select({ status: review.status })
        .from(review)
        .where(and(ownReviewAccess, eq(review.assignmentId, row.assignmentId)));
      summaries.push({
        assignmentId: row.assignmentId,
        teamName: row.teamName,
        status: row.status as ReviewAssignmentSummary["status"],
        assignedAt: row.assignedAt.toISOString(),
        dueAt: row.dueAt?.toISOString() ?? null,
        applicationStatus: row.applicationStatus,
        ranking: own?.status === "submitted" ? (ranks.get(row.assignmentId) ?? null) : null,
        reviewStatus: (own?.status as ReviewAssignmentSummary["reviewStatus"]) ?? null,
      });
    }
    return summaries;
  },

  getAssignment: async (
    ability: AppAbility,
    assignmentId: string,
    userId: string,
    cycleId: string,
  ): Promise<ReviewAssignmentDetail> => {
    const assigned = await assignmentRow(ability, assignmentId, userId, cycleId);
    const applicationRow = await readableApplication(ability, assigned.applicationId);
    const current = await ownReview(ability, assignmentId);
    const rubricRow = await rubricForApplication(ability, applicationRow, current?.rubricId).catch(
      (error: unknown) => {
        if (assigned.boardOnly && !current && error instanceof ConflictError) return null;
        throw error;
      },
    );
    const criteria = rubricRow ? await loadCriteria(ability, rubricRow.id) : [];
    const now = cycleNow(assigned);
    const peers = ability.can("readPeerReview", "Review")
      ? await db
          .select()
          .from(review)
          .where(
            and(
              predicate(ability, "readPeerReview", "Review", review),
              eq(review.applicationId, assigned.applicationId),
              ne(review.reviewerId, assigned.reviewerId),
              eq(review.status, "submitted"),
            ),
          )
      : [];
    const peerViews = await Promise.all(
      peers.map(async (item) => ({
        recommendation: item.recommendation,
        confidence: item.confidence,
        comments: item.comments,
        submittedAt: item.submittedAt!.toISOString(),
        scores: await reviewScores(ability, item.id, "readPeerReview"),
      })),
    );
    return {
      assignmentId: assigned.id,
      now: now.toISOString(),
      teamName: assigned.teamName,
      submittedAt: applicationRow.submittedAt?.toISOString() ?? null,
      responses: await responsesFor(ability, applicationRow),
      rubric: {
        version: rubricRow?.version ?? 0,
        criteria: criteria.map(({ position: _position, ...item }) => item),
      },
      review: current
        ? {
            id: current.id,
            status: current.status,
            recommendation: current.recommendation,
            confidence: current.confidence,
            comments: current.comments,
            submittedAt: current.submittedAt?.toISOString() ?? null,
            scores: await reviewScores(ability, current.id, "read"),
          }
        : null,
      editDeadline:
        current?.status === "submitted" &&
        assigned.cycleStatus === "reviewing" &&
        (!assigned.reviewOpensAt || assigned.reviewOpensAt <= now) &&
        assigned.reviewClosesAt &&
        assigned.reviewClosesAt > now
          ? assigned.reviewClosesAt.toISOString()
          : null,
      peerReviews: peerViews,
    };
  },

  saveDraft: async (
    ability: AppAbility,
    userId: string,
    assignmentId: string,
    cycleId: string,
    input: SaveReviewInput,
    final = false,
  ) => {
    const assigned = await assignmentRow(ability, assignmentId, userId, cycleId);
    const applicationRow = await readableApplication(ability, assigned.applicationId);
    if (applicationRow.applicantId === userId) throw new NotFoundError();
    const current = await ownReview(ability, assignmentId);
    const rubricRow = await rubricForApplication(ability, applicationRow, current?.rubricId);
    const criteria = await loadCriteria(ability, rubricRow.id);
    if (criteria.length === 0)
      throw new ConflictError("This committee's rubric has no criteria yet.");
    validateInput(input, criteria, final);
    const [cycle] = await db
      .select({
        status: recruitmentCycle.status,
        reviewOpensAt: recruitmentCycle.reviewOpensAt,
        reviewClosesAt: recruitmentCycle.reviewClosesAt,
        clockOffsetSeconds: recruitmentCycle.clockOffsetSeconds,
      })
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.id, assigned.cycleId));
    if (!cycle) throw new NotFoundError();
    const now = new Date();
    assertReviewWindow(cycle, cycleNow(cycle, now));

    const updateAccess = predicate(ability, "update", "Review", review);
    const assignmentUpdateAccess = predicate(
      ability,
      "update",
      "ReviewAssignment",
      reviewAssignment,
    );
    await db.transaction(async (tx) => {
      const [lockedAssignment] = await tx
        .select({ id: reviewAssignment.id })
        .from(reviewAssignment)
        .where(and(assignmentUpdateAccess, eq(reviewAssignment.id, assignmentId)))
        .for("update");
      if (!lockedAssignment) throw new NotFoundError();
      if (final) {
        await tx
          .select({ id: rubric.id })
          .from(rubric)
          .where(eq(rubric.id, rubricRow.id))
          .for("update");
      }
      const [existing] = await tx
        .select()
        .from(review)
        .where(and(updateAccess, eq(review.assignmentId, assignmentId)))
        .for("update");
      if (existing && existing.rubricId !== rubricRow.id) {
        throw new ConflictError(
          "The rubric changed while this review was opened. Reload and try again.",
        );
      }
      if (existing?.status === "submitted" && !final) validateInput(input, criteria, true);
      if (existing?.status === "submitted" && !existing.submittedAt) {
        throw new ConflictError("This review is invalid.");
      }
      if (existing?.status === "submitted" && final) {
        throw new ConflictError(
          "This review has already been submitted. Save edits before the review deadline.",
        );
      }
      if (existing?.status === "submitted" && !final && !cycle.reviewClosesAt) {
        throw new ConflictError(
          "Submitted reviews are locked because this cycle has no review deadline.",
        );
      }

      let reviewId = existing?.id;
      if (!existing) {
        assertCan(ability, "create", "Review", {
          teamId: assigned.teamId,
          reviewerId: assigned.reviewerId,
        });
        const [created] = await tx
          .insert(review)
          .values({
            assignmentId,
            applicationId: assigned.applicationId,
            reviewerId: assigned.reviewerId,
            teamId: assigned.teamId,
            rubricId: rubricRow.id,
            status: final ? "submitted" : "draft",
            recommendation: input.recommendation,
            confidence: input.confidence,
            comments: input.comments,
            submittedAt: final ? now : null,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: review.id });
        reviewId = created!.id;
      } else {
        assertCan(ability, "update", "Review", {
          teamId: existing.teamId,
          reviewerId: existing.reviewerId,
        });
        await tx
          .update(review)
          .set({
            status: final ? "submitted" : existing.status,
            recommendation: input.recommendation,
            confidence: input.confidence,
            comments: input.comments,
            submittedAt: final ? (existing.submittedAt ?? now) : existing.submittedAt,
            updatedAt: now,
          })
          .where(and(updateAccess, eq(review.id, existing.id)));
        reviewId = existing.id;
      }
      if (!reviewId) throw new NotFoundError();
      await tx.delete(reviewScore).where(eq(reviewScore.reviewId, reviewId));
      if (input.scores.length > 0) {
        await tx.insert(reviewScore).values(
          input.scores.map((item) => ({
            reviewId: reviewId!,
            rubricId: rubricRow.id,
            criterionId: item.criterionId,
            score: item.score,
          })),
        );
      }
      if (final) {
        await tx
          .update(reviewAssignment)
          .set({ status: "submitted" })
          .where(and(assignmentUpdateAccess, eq(reviewAssignment.id, assignmentId)));
        await tx
          .update(rubric)
          .set({ status: "locked", updatedAt: now })
          .where(and(eq(rubric.id, rubricRow.id), eq(rubric.status, "active")));
      } else if (assigned.status === "assigned") {
        await tx
          .update(reviewAssignment)
          .set({ status: "in_progress" })
          .where(and(assignmentUpdateAccess, eq(reviewAssignment.id, assignmentId)));
      }
      await tx.insert(auditEvent).values({
        actorUserId: userId,
        cycleId: assigned.cycleId,
        teamId: assigned.teamId,
        action: final
          ? "review.submitted"
          : existing?.status === "submitted"
            ? "review.edited"
            : "review.draft_saved",
        subjectType: "review",
        subjectId: reviewId,
        metadataJson: { scoreCount: input.scores.length },
        createdAt: now,
      });
    });
    return await reviewService.getAssignment(ability, assignmentId, userId, cycleId);
  },
};
