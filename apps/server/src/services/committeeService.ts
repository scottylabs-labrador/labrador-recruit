import type { AppAbility } from "@recruit/access-control";
import { drizzleWhere, forSubject, NotPermittedError } from "@recruit/access-control";
import type { AnswerMap, AnswerValue, QuestionDefinition } from "@recruit/common";
import {
  answer,
  application,
  applicationStatus,
  candidateProfile,
  form,
  formResponse,
  formVersion,
  question,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  team,
  user,
} from "@recruit/db/schema";
import { and, asc, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";

import { db } from "../lib/db.ts";
import { NotFoundError, ValidationFailedError } from "../middlewares/errorHandler.ts";

const FILTERABLE_STATUSES = new Set([
  "submitted",
  "under_review",
  "shortlisted",
  "interview",
  "decided",
  "withdrawn",
]);

function validateUuid(value: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new NotFoundError();
  }
}

function visibleApplicationWhere(ability: AppAbility) {
  try {
    return drizzleWhere(ability, "read", "Application", application);
  } catch (error) {
    if (error instanceof NotPermittedError) throw new NotFoundError();
    throw error;
  }
}

export interface ApplicantRow {
  applicationId: string;
  applicantName: string;
  submittedAt: string | null;
  status: string;
  completedReviews: number | null;
  assignedReviewers: number | null;
  assignedReviewerNames: string[] | null;
}

export interface ApplicationQuestionSet {
  title: string;
  questions: QuestionDefinition[];
  answers: AnswerMap;
}

export interface StaffApplicationDetail {
  applicationId: string;
  cycleId: string;
  teamId: string;
  applicantName: string;
  teamName: string;
  cycleName: string;
  status: string;
  submittedAt: string | null;
  commonResponse: ApplicationQuestionSet | null;
  committeeResponse: ApplicationQuestionSet | null;
  reviewerAssignments: { reviewerName: string; status: string }[] | null;
}

function toQuestion(row: {
  questionKey: string;
  type: QuestionDefinition["type"];
  label: string;
  description: string | null;
  required: boolean;
  position: number;
  configJson: unknown;
  visibilityRuleJson: unknown;
}): QuestionDefinition {
  return {
    questionKey: row.questionKey,
    type: row.type,
    label: row.label,
    description: row.description,
    required: row.required,
    position: row.position,
    config: row.configJson as QuestionDefinition["config"],
    visibilityRule: row.visibilityRuleJson as QuestionDefinition["visibilityRule"],
  };
}

async function readQuestionSet(responseId: string): Promise<ApplicationQuestionSet | null> {
  const [response] = await db
    .select({
      formVersionId: formResponse.formVersionId,
      title: form.title,
    })
    .from(formResponse)
    .innerJoin(formVersion, eq(formVersion.id, formResponse.formVersionId))
    .innerJoin(form, eq(form.id, formVersion.formId))
    .where(eq(formResponse.id, responseId));

  if (!response) return null;

  const [questionRows, answerRows] = await Promise.all([
    db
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
      .where(eq(question.formVersionId, response.formVersionId))
      .orderBy(asc(question.position)),
    db
      .select({ questionKey: question.questionKey, value: answer.valueJsonb })
      .from(answer)
      .innerJoin(question, eq(question.id, answer.questionId))
      .where(eq(answer.formResponseId, responseId)),
  ]);

  return {
    title: response.title,
    questions: questionRows.map(toQuestion),
    answers: Object.fromEntries(
      answerRows.map((row) => [row.questionKey, row.value as AnswerValue]),
    ),
  };
}

export const committeeService = {
  validateCycleId(cycleId: string): void {
    validateUuid(cycleId);
  },

  /** Resolve a row's cycle only to build its scoped ability; response data is fetched later. */
  async applicationCycleId(applicationId: string): Promise<string> {
    const [row] = await db
      .select({ cycleId: recruitmentOpening.cycleId })
      .from(application)
      .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
      .where(eq(application.id, applicationId));
    if (!row) throw new NotFoundError();
    return row.cycleId;
  },

  async listApplicants(
    ability: AppAbility,
    teamId: string,
    cycleId: string,
    opts: {
      search?: string;
      status?: string;
      sort?: "submittedAt" | "reviewProgress";
      direction?: "asc" | "desc";
    },
  ): Promise<ApplicantRow[]> {
    validateUuid(teamId);
    validateUuid(cycleId);
    if (opts.status && !FILTERABLE_STATUSES.has(opts.status)) {
      throw new ValidationFailedError("Choose a valid application status.");
    }
    if ((opts.search?.length ?? 0) > 120) {
      throw new ValidationFailedError("Search text must be 120 characters or fewer.");
    }
    const applicationWhere = visibleApplicationWhere(ability);
    // This committee's director, or the Director of ScottyLabs. A reviewer reads
    // their own assignments only, which this check does not name, so it refuses them.
    const isDirector = ability.can("read", forSubject("ReviewAssignment", { teamId }) as never);
    let sortOrder = desc(application.submittedAt);
    if (opts.sort === "submittedAt" && opts.direction === "asc")
      sortOrder = asc(application.submittedAt);

    const rows = await db
      .select({
        applicationId: application.id,
        applicantName: user.name,
        submittedAt: application.submittedAt,
        status: application.status,
      })
      .from(application)
      .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
      .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
      .innerJoin(user, eq(user.id, candidateProfile.userId))
      .where(
        and(
          applicationWhere,
          eq(application.teamId, teamId),
          eq(recruitmentOpening.cycleId, cycleId),
          eq(candidateProfile.cycleId, cycleId),
          isNotNull(application.submittedAt),
          opts.status
            ? eq(application.status, opts.status as (typeof applicationStatus.enumValues)[number])
            : undefined,
          opts.search
            ? sql`lower(${user.name}) like ${`%${opts.search.toLowerCase()}%`}`
            : undefined,
        ),
      )
      .orderBy(sortOrder);

    const ids = rows.map((row) => row.applicationId);
    const assignments =
      isDirector && ids.length > 0
        ? await db
            .select({
              applicationId: reviewAssignment.applicationId,
              status: review.status,
              reviewerName: user.name,
            })
            .from(reviewAssignment)
            .leftJoin(review, eq(review.assignmentId, reviewAssignment.id))
            .innerJoin(user, eq(user.id, reviewAssignment.reviewerId))
            .where(
              and(
                inArray(reviewAssignment.applicationId, ids),
                eq(reviewAssignment.teamId, teamId),
                ne(reviewAssignment.status, "cancelled"),
                ne(reviewAssignment.status, "conflicted"),
              ),
            )
        : [];
    const assigned = new Map<string, number>();
    const completed = new Map<string, number>();
    const reviewerNames = new Map<string, string[]>();
    for (const item of assignments) {
      assigned.set(item.applicationId, (assigned.get(item.applicationId) ?? 0) + 1);
      reviewerNames.set(item.applicationId, [
        ...(reviewerNames.get(item.applicationId) ?? []),
        item.reviewerName,
      ]);
      if (item.status === "submitted") {
        completed.set(item.applicationId, (completed.get(item.applicationId) ?? 0) + 1);
      }
    }

    const result = rows.map((row) => ({
      applicationId: row.applicationId,
      applicantName: row.applicantName ?? "Applicant",
      submittedAt: row.submittedAt?.toISOString() ?? null,
      status: row.status,
      completedReviews: isDirector ? (completed.get(row.applicationId) ?? 0) : null,
      assignedReviewers: isDirector ? (assigned.get(row.applicationId) ?? 0) : null,
      assignedReviewerNames: isDirector ? (reviewerNames.get(row.applicationId) ?? []) : null,
    }));
    if (opts.sort === "reviewProgress") {
      result.sort((left, right) => {
        const leftProgress = !left.assignedReviewers
          ? 0
          : (left.completedReviews ?? 0) / left.assignedReviewers;
        const rightProgress = !right.assignedReviewers
          ? 0
          : (right.completedReviews ?? 0) / right.assignedReviewers;
        return (opts.direction === "asc" ? 1 : -1) * (leftProgress - rightProgress);
      });
    }
    return result;
  },

  async getApplication(
    ability: AppAbility,
    applicationId: string,
    cycleId: string,
  ): Promise<StaffApplicationDetail> {
    const scope = visibleApplicationWhere(ability);
    const [row] = await db
      .select({
        applicationId: application.id,
        profileId: candidateProfile.id,
        applicantName: user.name,
        teamId: application.teamId,
        teamName: team.name,
        cycleId: recruitmentCycle.id,
        cycleName: recruitmentCycle.name,
        status: application.status,
        submittedAt: application.submittedAt,
        openingId: application.openingId,
      })
      .from(application)
      .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
      .innerJoin(user, eq(user.id, candidateProfile.userId))
      .innerJoin(recruitmentOpening, eq(recruitmentOpening.id, application.openingId))
      .innerJoin(team, eq(team.id, application.teamId))
      .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
      .where(
        and(
          eq(application.id, applicationId),
          scope,
          eq(recruitmentOpening.cycleId, cycleId),
          eq(candidateProfile.cycleId, cycleId),
          isNotNull(application.submittedAt),
        ),
      );

    if (!row) throw new NotFoundError();
    const canViewReviewerAssignments = ability.can(
      "read",
      forSubject("ReviewAssignment", { teamId: row.teamId }) as never,
    );
    const assignments = canViewReviewerAssignments
      ? await db
          .select({ reviewerName: user.name, status: reviewAssignment.status })
          .from(reviewAssignment)
          .innerJoin(user, eq(user.id, reviewAssignment.reviewerId))
          .where(
            and(
              eq(reviewAssignment.applicationId, row.applicationId),
              eq(reviewAssignment.teamId, row.teamId),
              ne(reviewAssignment.status, "cancelled"),
            ),
          )
      : null;

    const [committeeResponseRow] = await db
      .select({ id: formResponse.id, version: formVersion.version })
      .from(formResponse)
      .innerJoin(formVersion, eq(formVersion.id, formResponse.formVersionId))
      .innerJoin(form, eq(form.id, formVersion.formId))
      .where(
        and(
          eq(formResponse.applicationId, row.applicationId),
          eq(formResponse.status, "submitted"),
          eq(form.kind, "committee"),
          eq(form.cycleId, cycleId),
          eq(form.openingId, row.openingId),
        ),
      )
      .orderBy(desc(formVersion.version))
      .limit(1);
    const [commonResponseRow] = await db
      .select({ id: formResponse.id, version: formVersion.version })
      .from(formResponse)
      .innerJoin(formVersion, eq(formVersion.id, formResponse.formVersionId))
      .innerJoin(form, eq(form.id, formVersion.formId))
      .where(
        and(
          eq(formResponse.candidateProfileId, row.profileId),
          eq(formResponse.status, "submitted"),
          eq(form.kind, "common"),
          eq(form.cycleId, cycleId),
        ),
      )
      .orderBy(desc(formVersion.version))
      .limit(1);

    return {
      applicationId: row.applicationId,
      cycleId: row.cycleId,
      teamId: row.teamId,
      applicantName: row.applicantName ?? "Applicant",
      teamName: row.teamName,
      cycleName: row.cycleName,
      status: row.status,
      submittedAt: row.submittedAt?.toISOString() ?? null,
      commonResponse: commonResponseRow ? await readQuestionSet(commonResponseRow.id) : null,
      committeeResponse: committeeResponseRow
        ? await readQuestionSet(committeeResponseRow.id)
        : null,
      reviewerAssignments:
        assignments?.map((assignment) => ({
          reviewerName: assignment.reviewerName,
          status: assignment.status,
        })) ?? null,
    };
  },
};
