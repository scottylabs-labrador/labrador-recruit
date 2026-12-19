import {
  leadership,
  application,
  auditEvent,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  reviewScore,
  rubric,
  rubricCriterion,
  team,
} from "@recruit/db/schema";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { authHeader, seedApplicant, seedStaff } from "./fixtures.ts";
import { testDb } from "./harness.ts";

const now = new Date();
const past = new Date(Date.now() - 60 * 60 * 1000);
const future = new Date(Date.now() + 60 * 60 * 1000);

let cycleId: string;
let teamId: string;
let assignmentId: string;
let reviewerHeaders: Record<string, string>;
let unassignedReviewerHeaders: Record<string, string>;
let criterionId: string;

beforeEach(async () => {
  await seedApplicant("director");
  const [cycle] = await testDb
    .insert(recruitmentCycle)
    .values({
      slug: "spring-2027",
      name: "Spring 2027",
      status: "reviewing",
      reviewOpensAt: past,
      reviewClosesAt: future,
      createdBy: "director",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: recruitmentCycle.id });
  cycleId = cycle!.id;
  const [committee] = await testDb
    .insert(team)
    .values({ slug: "labrador", name: "Labrador", createdAt: now, updatedAt: now })
    .returning({ id: team.id });
  teamId = committee!.id;
  await seedStaff("reviewer", { role: "reviewer", teamId, cycleId });
  reviewerHeaders = authHeader({ sub: "reviewer-sub" });
  await seedStaff("noassignment", { role: "reviewer", teamId, cycleId });
  unassignedReviewerHeaders = authHeader({ sub: "noassignment-sub" });
  const [opening] = await testDb
    .insert(recruitmentOpening)
    .values({ cycleId, teamId, status: "closed", createdAt: now, updatedAt: now })
    .returning({ id: recruitmentOpening.id });
  await seedApplicant("applicant");
  const [profile] = await testDb
    .insert(candidateProfile)
    .values({ userId: "applicant", cycleId, createdAt: now, updatedAt: now })
    .returning({ id: candidateProfile.id });
  const [applicationRow] = await testDb
    .insert(application)
    .values({
      candidateProfileId: profile!.id,
      openingId: opening!.id,
      teamId,
      status: "under_review",
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: application.id });
  const [activeRubric] = await testDb
    .insert(rubric)
    .values({
      openingId: opening!.id,
      teamId,
      version: 1,
      status: "active",
      createdBy: "director",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: rubric.id });
  const [criterion] = await testDb
    .insert(rubricCriterion)
    .values({
      rubricId: activeRubric!.id,
      name: "Problem solving",
      minimumScore: 1,
      maximumScore: 5,
      weight: "1.000",
      position: 1,
    })
    .returning({ id: rubricCriterion.id });
  criterionId = criterion!.id;
  await seedStaff("peerreviewer", { role: "reviewer", teamId, cycleId });
  await seedStaff("draftpeer", { role: "reviewer", teamId, cycleId });

  const [assignment] = await testDb
    .insert(reviewAssignment)
    .values({
      applicationId: applicationRow!.id,
      teamId,
      reviewerId: "reviewer",
      assignedBy: "director",
      status: "assigned",
      assignedAt: now,
    })
    .returning({ id: reviewAssignment.id });
  assignmentId = assignment!.id;
  const [peerAssignment] = await testDb
    .insert(reviewAssignment)
    .values({
      applicationId: applicationRow!.id,
      teamId,
      reviewerId: "peerreviewer",
      assignedBy: "director",
      status: "submitted",
      assignedAt: now,
    })
    .returning({ id: reviewAssignment.id });
  await testDb.insert(review).values({
    assignmentId: peerAssignment!.id,
    applicationId: applicationRow!.id,
    reviewerId: "peerreviewer",
    teamId,
    rubricId: activeRubric!.id,
    status: "submitted",
    recommendation: "yes",
    confidence: "high",
    comments: "Synthetic peer comment",
    submittedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  const [draftPeerAssignment] = await testDb
    .insert(reviewAssignment)
    .values({
      applicationId: applicationRow!.id,
      teamId,
      reviewerId: "draftpeer",
      assignedBy: "director",
      status: "in_progress",
      assignedAt: now,
    })
    .returning({ id: reviewAssignment.id });
  await testDb.insert(review).values({
    assignmentId: draftPeerAssignment!.id,
    applicationId: applicationRow!.id,
    reviewerId: "draftpeer",
    teamId,
    rubricId: activeRubric!.id,
    status: "draft",
    recommendation: "no",
    confidence: "low",
    comments: "Draft peer comment",
    submittedAt: null,
    createdAt: now,
    updatedAt: now,
  });
});

describe("reviewer flow", () => {
  it("allows board members to independently start and score submissions until removed", async () => {
    const advisor = await seedApplicant("advisor");
    const base = "/v1/cycles/" + cycleId + "/review/assignments";
    const board = base + "/board/";
    await request(app)
      .get(board + "available")
      .set(unassignedReviewerHeaders)
      .expect(404);
    await testDb.insert(leadership).values({
      section: "Senior Advisory Board",
      name: "Example Advisor",
      andrewId: "advisor",
      position: "Member",
      id: "Senior Advisory Board|advisor",
    });
    const list = await request(app)
      .get(board + "available")
      .set(advisor.headers)
      .expect(200);
    expect(list.body).toHaveLength(1);
    const url = board + list.body[0].applicationId;
    await request(app).post(url).set(unassignedReviewerHeaders).expect(404);
    const started = await request(app).post(url).set(advisor.headers).expect(200);
    const detail = base + "/" + started.body.assignmentId;
    await request(app)
      .get(board + "available")
      .set(advisor.headers)
      .expect(200, []);
    await request(app).post(url).set(advisor.headers).expect(404);
    const opened = await request(app).get(detail).set(advisor.headers).expect(200);
    expect(opened.body.peerReviews).toEqual([]);
    await request(app)
      .post(detail + "/submit")
      .set(advisor.headers)
      .send({
        scores: [{ criterionId, score: 4 }],
        recommendation: "yes",
        confidence: "medium",
        comments: "Board review",
      })
      .expect(200);
    await testDb.delete(leadership).where(eq(leadership.andrewId, "advisor"));
    await request(app).get(detail).set(advisor.headers).expect(404);
  });

  it("denies an assignment probe, keeps peers hidden before and after submit", async () => {
    const noAssignment = await request(app)
      .get(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}`)
      .set(unassignedReviewerHeaders);
    expect(noAssignment.status).toBe(404);

    const [otherCycle] = await testDb
      .insert(recruitmentCycle)
      .values({
        slug: "fall-2026",
        name: "Fall 2026",
        status: "archived",
        createdBy: "director",
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: recruitmentCycle.id });
    const otherCycleProbe = await request(app)
      .get(`/v1/cycles/${otherCycle!.id}/review/assignments/${assignmentId}`)
      .set(reviewerHeaders);
    expect(otherCycleProbe.status).toBe(404);

    const before = await request(app)
      .get(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}`)
      .set(reviewerHeaders);
    expect(before.status).toBe(200);
    expect(before.body.peerReviews).toEqual([]);
    expect(before.body.review).toBeNull();

    const draft = await request(app)
      .patch(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}/draft`)
      .set(reviewerHeaders)
      .send({
        scores: [{ criterionId, score: 4 }],
        recommendation: "yes",
        confidence: "medium",
        comments: "My private draft",
      });
    expect(draft.status).toBe(200);
    expect(draft.body.review.status).toBe("draft");
    expect(draft.body.peerReviews).toEqual([]);

    const afterReload = await request(app)
      .get(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}`)
      .set(reviewerHeaders);
    expect(afterReload.status).toBe(200);
    expect(afterReload.body.review.comments).toBe("My private draft");
    expect(afterReload.body.peerReviews).toEqual([]);

    const submitted = await request(app)
      .post(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}/submit`)
      .set(reviewerHeaders)
      .send({
        scores: [{ criterionId, score: 4 }],
        recommendation: "yes",
        confidence: "medium",
        comments: "My submitted review",
      });
    expect(submitted.status).toBe(200);
    expect(submitted.body.review.status).toBe("submitted");
    expect(submitted.body.peerReviews).toEqual([]);
    expect(submitted.body.editDeadline).toBeTruthy();

    const queue = await request(app)
      .get(`/v1/cycles/${cycleId}/review/assignments`)
      .set(reviewerHeaders);
    expect(queue.status).toBe(200);
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].assignmentId).toBe(assignmentId);
    expect(queue.body[0].reviewStatus).toBe("submitted");
    expect(queue.body[0].ranking).toMatchObject({ place: 1, score: "4.00" });

    const edit = await request(app)
      .patch(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}/draft`)
      .set(reviewerHeaders)
      .send({
        scores: [{ criterionId, score: 5 }],
        recommendation: "strong_yes",
        confidence: "high",
        comments: "Updated before the deadline",
      });
    expect(edit.status).toBe(200);
    expect(edit.body.review.status).toBe("submitted");
    expect(edit.body.review.comments).toBe("Updated before the deadline");
    const edits = await testDb
      .select({ action: auditEvent.action })
      .from(auditEvent)
      .where(eq(auditEvent.subjectId, edit.body.review.id));
    expect(edits.map((row) => row.action)).toContain("review.edited");

    await testDb
      .update(recruitmentCycle)
      .set({ reviewClosesAt: null })
      .where(eq(recruitmentCycle.id, cycleId));
    const locked = await request(app)
      .get("/v1/cycles/" + cycleId + "/review/assignments/" + assignmentId)
      .set(reviewerHeaders);
    expect(locked.body.editDeadline).toBeNull();
    const denied = await request(app)
      .patch("/v1/cycles/" + cycleId + "/review/assignments/" + assignmentId + "/draft")
      .set(reviewerHeaders)
      .send({
        scores: [{ criterionId, score: 2 }],
        recommendation: "no",
        confidence: "high",
        comments: null,
      });
    expect(denied.status).toBe(409);
  });

  it("requires every rubric score and refuses self-review", async () => {
    const incomplete = await request(app)
      .post(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}/submit`)
      .set(reviewerHeaders)
      .send({ scores: [], recommendation: "yes", confidence: "high", comments: null });
    expect(incomplete.status).toBe(422);

    await testDb.update(candidateProfile).set({ userId: "reviewer" });
    const selfReview = await request(app)
      .get(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}`)
      .set(reviewerHeaders);
    expect(selfReview.status).toBe(404);
    const selfSubmit = await request(app)
      .post(`/v1/cycles/${cycleId}/review/assignments/${assignmentId}/submit`)
      .set(reviewerHeaders)
      .send({
        scores: [{ criterionId, score: 4 }],
        recommendation: "yes",
        confidence: "high",
        comments: null,
      });
    expect(selfSubmit.status).toBe(404);
  });
});

describe("committee read targets and saved rankings", () => {
  it("counts submitted reviews once, recomputes live means and preserves prior snapshots", async () => {
    const lead = await seedStaff("ranklead", { role: "committee_director", cycleId, teamId });
    const url = `/v1/cycles/${cycleId}/teams/${teamId}/rankings`;
    const read = () => request(app).get(url).set(lead.headers).expect(200);
    const setTarget = (requiredReads: number) =>
      request(app).patch(url).set(lead.headers).send({ requiredReads }).expect(200);
    const [peer] = await testDb.select().from(review).where(eq(review.reviewerId, "peerreviewer"));
    await testDb.insert(reviewScore).values({
      reviewId: peer!.id,
      rubricId: peer!.rubricId,
      criterionId,
      score: 5,
    });
    const assignment = `/v1/cycles/${cycleId}/review/assignments/${assignmentId}`;
    const payload = {
      scores: [{ criterionId, score: 3 }],
      recommendation: "yes",
      confidence: "medium",
      comments: "Confidential notes",
    };
    await request(app)
      .patch(assignment + "/draft")
      .set(reviewerHeaders)
      .send(payload)
      .expect(200);
    const initial = await read();
    expect(initial.body).toMatchObject({
      requiredReads: 3,
      remainingReads: 2,
      remainingApplications: 1,
      rows: [{ applicationId: peer!.applicationId, place: 1, score: 100, reads: 1 }],
    });
    await setTarget(2);
    const before = await read();
    expect(before.body).toMatchObject({
      requiredReads: 2,
      remainingReads: 1,
      remainingApplications: 1,
    });
    await request(app)
      .post(url + "/snapshots")
      .set(lead.headers)
      .expect(200);
    await request(app)
      .post(assignment + "/submit")
      .set(reviewerHeaders)
      .send(payload)
      .expect(200);
    const after = await read();
    expect(after.body).toMatchObject({
      requiredReads: 2,
      remainingReads: 0,
      remainingApplications: 0,
      rows: [{ applicationId: peer!.applicationId, place: 1, score: 75, reads: 2 }],
    });
    expect(after.body.rows[0].contributions).toHaveLength(2);
    expect(JSON.stringify(after.body)).not.toContain("Confidential notes");
    await setTarget(0);
    const disabled = await read();
    expect(disabled.body).toMatchObject({
      requiredReads: 0,
      remainingReads: 0,
      remainingApplications: 0,
      snapshots: [{ requiredReads: 2, rows: before.body.rows }],
    });
  });
});
