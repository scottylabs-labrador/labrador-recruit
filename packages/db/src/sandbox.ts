/**
 * The test cycle's contents: two committees, twelve applicants and four
 * reviewers, all invented. See ADR 0014.
 *
 * Unlike `seed.ts`, this runs beside real data in production. So it deletes only
 * rows carrying the sandbox flag, and everything it writes hangs from a cycle and
 * two teams that carry it.
 */
import { eq, inArray } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import { APPLICANTS, COMMON_QUESTIONS, CRITERIA } from "./fictional.ts";
import {
  answer,
  application,
  applicationStatusEvent,
  candidateProfile,
  form,
  formResponse,
  formVersion,
  permissionGrant,
  question,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  reviewScore,
  rubric,
  rubricCriterion,
  sandboxViewAs,
  team,
  user,
} from "./schema/index.ts";

type Database = PgDatabase<PgQueryResultHKT>;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Where a freshly made test cycle starts. */
export type SandboxStage = "before" | "open" | "reviewing";

/** Days from now that applications open, that they close, and that reviews are due. */
const DATES: Record<SandboxStage, [number, number, number]> = {
  before: [7, 21, 35],
  open: [-7, 14, 28],
  reviewing: [-28, -7, 14],
};
const CYCLE_STATUS = { before: "scheduled", open: "open", reviewing: "reviewing" } as const;
const OPENING_STATUS = { before: "draft", open: "open", reviewing: "closed" } as const;

/*
 * A double hyphen in every slug, which the setup page refuses, so that a real
 * cycle or committee can never be holding the name this needs.
 */
const TEAMS = [
  {
    slug: "sandbox--labrador",
    name: "Labrador (test)",
    description: "A made-up committee for trying things out.",
    reviewers: ["test-robin-ito", "test-sam-okoro"],
  },
  {
    slug: "sandbox--design",
    name: "Design (test)",
    description: "Another made-up committee for trying things out.",
    reviewers: ["test-noa-berg", "test-leo-varga"],
  },
];

const REVIEWERS = [
  { id: "test-robin-ito", name: "Robin Ito" },
  { id: "test-sam-okoro", name: "Sam Okoro" },
  { id: "test-noa-berg", name: "Noa Berg" },
  { id: "test-leo-varga", name: "Leo Varga" },
];

/** An Andrew ID has no hyphen, so these can never be a real person's. */
const applicantId = (id: string) => `test-${id}`;

const COMMITTEE_QUESTIONS = [
  {
    questionKey: "why-this-committee",
    type: "long_text" as const,
    label: "Why this committee in particular?",
    required: true,
    configJson: { maxLength: 200, lengthUnit: "words" },
  },
  {
    questionKey: "skills",
    type: "multi_select" as const,
    label: "What would you like to work on?",
    required: true,
    configJson: { choices: ["Building", "Designing", "Planning", "Writing"] },
  },
  {
    questionKey: "hours",
    type: "dropdown" as const,
    label: "How many hours a week can you give?",
    required: false,
    configJson: { choices: ["1 to 3", "4 to 6", "7 or more"] },
  },
];

const RECOMMENDATIONS = ["yes", "strong_yes", "yes", "no"] as const;
const CONFIDENCE = ["medium", "high", "low"] as const;

/** Removes the test cycle, its committees and every view of it. Nothing real carries the flag. */
export async function clearSandbox(db: Database): Promise<void> {
  const cycles = db
    .select({ id: recruitmentCycle.id })
    .from(recruitmentCycle)
    .where(eq(recruitmentCycle.isSandbox, true));
  const teams = db.select({ id: team.id }).from(team).where(eq(team.isSandbox, true));
  await db.delete(sandboxViewAs);
  /*
   * What people wrote goes first, then what they wrote it about. A review holds
   * on to its rubric and an answer to its form version, so deleting the cycle
   * alone is refused as soon as there is one of either.
   */
  await db.delete(application).where(inArray(application.teamId, teams));
  await db.delete(candidateProfile).where(inArray(candidateProfile.cycleId, cycles));
  await db.delete(recruitmentCycle).where(eq(recruitmentCycle.isSandbox, true));
  await db.delete(team).where(eq(team.isSandbox, true));
}

async function one<T>(rows: PromiseLike<T[]>): Promise<T> {
  const [row] = await rows;
  if (row === undefined) throw new Error("An insert returned no row.");
  return row;
}

/** A published form with these questions, returning each question's id by its key. */
async function publishForm(
  db: Database,
  values: typeof form.$inferInsert,
  questions: readonly Omit<typeof question.$inferInsert, "formVersionId" | "position">[],
  createdBy: string,
) {
  const at = { createdAt: values.createdAt, updatedAt: values.updatedAt };
  const created = await one(db.insert(form).values(values).returning({ id: form.id }));
  const version = await one(
    db
      .insert(formVersion)
      .values({
        formId: created.id,
        version: 1,
        status: "published",
        publishedAt: values.createdAt,
        createdBy,
        ...at,
      })
      .returning({ id: formVersion.id }),
  );
  const rows = await db
    .insert(question)
    .values(
      questions.map((spec, index) => ({
        ...spec,
        formVersionId: version.id,
        position: index + 1,
      })),
    )
    .returning({ id: question.id, key: question.questionKey });
  return {
    versionId: version.id,
    questionIds: new Map(rows.map((row) => [row.key, row.id])),
  };
}

type Published = Awaited<ReturnType<typeof publishForm>>;

/** One response and its answers. */
async function respond(
  db: Database,
  to: Published,
  owner: { candidateProfileId: string } | { applicationId: string },
  answers: Record<string, unknown>,
  submittedAt: Date | null,
  createdAt: Date,
) {
  const response = await one(
    db
      .insert(formResponse)
      .values({
        ...owner,
        formVersionId: to.versionId,
        status: submittedAt ? "submitted" : "draft",
        submittedAt,
        revision: 1,
        createdAt,
        updatedAt: createdAt,
      })
      .returning({ id: formResponse.id }),
  );
  await db.insert(answer).values(
    Object.entries(answers).map(([key, value]) => ({
      formResponseId: response.id,
      formVersionId: to.versionId,
      questionId: to.questionIds.get(key)!,
      valueJsonb: value,
      updatedAt: createdAt,
    })),
  );
}

/** Builds the test cycle at one stage. The caller clears the old one first, in the same transaction. */
export async function buildSandbox(
  db: Database,
  { createdBy, stage, now }: { createdBy: string; stage: SandboxStage; now: Date },
): Promise<string> {
  const at = { createdAt: now, updatedAt: now };
  const [opens, closes, reviewsDue] = DATES[stage].map(
    (days) => new Date(now.getTime() + days * DAY),
  ) as [Date, Date, Date];

  await db
    .insert(user)
    .values(
      [...REVIEWERS, ...APPLICANTS.map(({ id, name }) => ({ id: applicantId(id), name }))].map(
        (person) => ({
          ...person,
          // `.invalid` can never receive mail (RFC 2606).
          email: `${person.id}@example.invalid`,
          emailVerified: true,
          ...at,
        }),
      ),
    )
    .onConflictDoNothing();

  const cycle = await one(
    db
      .insert(recruitmentCycle)
      .values({
        slug: "sandbox--cycle",
        name: "Test cycle",
        description: "A practice cycle with made-up people. Nothing here is real.",
        status: CYCLE_STATUS[stage],
        isSandbox: true,
        opensAt: opens,
        closesAt: closes,
        reviewOpensAt: closes,
        reviewClosesAt: reviewsDue,
        requirePreferenceRanking: true,
        createdBy,
        ...at,
      })
      .returning({ id: recruitmentCycle.id }),
  );
  const cycleId = cycle.id;

  const commonForm = await publishForm(
    db,
    { cycleId, kind: "common", title: "Shared questions", ...at },
    COMMON_QUESTIONS,
    createdBy,
  );

  const committees = [];
  for (const [index, { reviewers, ...details }] of TEAMS.entries()) {
    const { id: teamId } = await one(
      db
        .insert(team)
        .values({ ...details, isSandbox: true, displayOrder: index, ...at })
        .returning({ id: team.id }),
    );
    const { id: openingId } = await one(
      db
        .insert(recruitmentOpening)
        .values({
          cycleId,
          teamId,
          isSandbox: true,
          status: OPENING_STATUS[stage],
          capacity: 4,
          minimumReviews: 2,
          matchingPolicyJson: {
            pools: [{ label: "Reviewers", reviewerIds: reviewers }],
            atLeastFrom: [],
            keepApart: [],
            maxPerReviewer: null,
            dueAt: null,
          },
          ...at,
        })
        .returning({ id: recruitmentOpening.id }),
    );
    const committeeForm = await publishForm(
      db,
      { cycleId, teamId, openingId, kind: "committee", title: `${details.name} questions`, ...at },
      COMMITTEE_QUESTIONS,
      createdBy,
    );
    const { id: rubricId } = await one(
      db
        .insert(rubric)
        .values({ openingId, teamId, version: 1, status: "active", createdBy, ...at })
        .returning({ id: rubric.id }),
    );
    const criteria = await db
      .insert(rubricCriterion)
      .values(
        CRITERIA.map((criterion) => ({ ...criterion, rubricId, minimumScore: 1, maximumScore: 5 })),
      )
      .returning({ id: rubricCriterion.id });
    await db.insert(permissionGrant).values(
      reviewers.map((userId) => ({
        userId,
        role: "reviewer" as const,
        scope: "team" as const,
        teamId,
        cycleId,
        grantedBy: createdBy,
        createdAt: now,
      })),
    );
    committees.push({ teamId, openingId, form: committeeForm, rubricId, criteria, reviewers });
  }

  // Nobody has applied to a cycle that has not opened.
  if (stage === "before") return cycleId;

  let reviewed = 0;
  for (const [index, person] of APPLICANTS.entries()) {
    // The first has not finished and the last changed their mind, so both show up somewhere.
    const isDraft = index === 0;
    const isWithdrawn = index === APPLICANTS.length - 1;
    const startedAt = new Date(opens.getTime() + (index + 1) * 12 * HOUR);
    const submittedAt = isDraft ? null : startedAt;
    const written = { createdAt: startedAt, updatedAt: startedAt };

    const profile = await one(
      db
        .insert(candidateProfile)
        .values({
          userId: applicantId(person.id),
          cycleId,
          commonLockedAt: submittedAt,
          ...written,
        })
        .returning({ id: candidateProfile.id }),
    );
    const likesAi = index % 3 === 0;
    await respond(
      db,
      commonForm,
      { candidateProfileId: profile.id },
      {
        "full-name": person.name,
        major: person.major,
        "graduation-year": person.year,
        "interest-area": likesAi ? "AI / Machine Learning" : "Software",
        // Asked only of people who chose AI, so answered only by them.
        ...(likesAi ? { "ai-project": "A classifier for a course project." } : {}),
        motivation: `${person.name} is made up, and would like to build things here.`,
      },
      submittedAt,
      startedAt,
    );

    // Everybody applies to the first committee, and every third person to both.
    for (const [rank, committee] of committees.slice(0, likesAi ? 2 : 1).entries()) {
      const activeStatus = stage === "reviewing" ? "under_review" : "submitted";
      const status = isDraft ? "draft" : isWithdrawn ? "withdrawn" : activeStatus;
      const { id: applicationId } = await one(
        db
          .insert(application)
          .values({
            candidateProfileId: profile.id,
            openingId: committee.openingId,
            teamId: committee.teamId,
            status,
            preferenceRank: rank + 1,
            submittedAt,
            withdrawnAt: isWithdrawn ? submittedAt : null,
            ...written,
          })
          .returning({ id: application.id }),
      );
      await respond(
        db,
        committee.form,
        { applicationId },
        {
          "why-this-committee": `This is a made-up answer from ${person.name}.`,
          skills: index % 2 === 0 ? ["Building", "Writing"] : ["Designing"],
          hours: "4 to 6",
        },
        submittedAt,
        startedAt,
      );
      if (submittedAt)
        await db.insert(applicationStatusEvent).values({
          applicationId,
          oldStatus: "draft",
          newStatus: "submitted",
          event: "submitted",
          createdAt: submittedAt,
        });
      if (stage !== "reviewing" || isDraft || isWithdrawn) continue;

      // Two readers each. Every fourth second read is still to be done.
      reviewed += 1;
      for (const [seat, reviewerId] of committee.reviewers.entries()) {
        const done = seat === 0 || reviewed % 4 !== 0;
        const { id: assignmentId } = await one(
          db
            .insert(reviewAssignment)
            .values({
              applicationId,
              teamId: committee.teamId,
              reviewerId,
              assignedBy: createdBy,
              status: done ? "submitted" : "assigned",
              assignedAt: now,
              dueAt: reviewsDue,
            })
            .returning({ id: reviewAssignment.id }),
        );
        if (!done) continue;
        const { id: reviewId } = await one(
          db
            .insert(review)
            .values({
              assignmentId,
              applicationId,
              reviewerId,
              teamId: committee.teamId,
              rubricId: committee.rubricId,
              status: "submitted",
              recommendation: RECOMMENDATIONS[(reviewed + seat) % RECOMMENDATIONS.length]!,
              confidence: CONFIDENCE[(reviewed + seat) % CONFIDENCE.length]!,
              comments: "A made-up review.",
              submittedAt: now,
              ...at,
            })
            .returning({ id: review.id }),
        );
        await db.insert(reviewScore).values(
          committee.criteria.map((criterion, position) => ({
            reviewId,
            rubricId: committee.rubricId,
            criterionId: criterion.id,
            // From the position alone, so that a ranking can be checked by hand.
            score: 1 + ((reviewed * 2 + position + seat) % 5),
          })),
        );
      }
    }
  }
  return cycleId;
}
