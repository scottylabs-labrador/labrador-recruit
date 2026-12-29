import { NO_MATCHING_POLICY } from "@recruit/common";
import {
  application,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  rubric,
  rubricCriterion,
  team,
  user,
} from "@recruit/db/schema";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { planDistribution } from "../src/lib/planDistribution.ts";
import { type Adversary, seedAdversaries, seedApplicant, seedStaff } from "./fixtures.ts";
import { testDb } from "./harness.ts";

const now = new Date();
const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
const future = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

let teamId: string;
let otherTeamId: string;
let cycleId: string;
let otherCycleId: string;
let applicationId: string;
let headers: Record<Adversary, Record<string, string>>;
let questionEditorHeaders: Record<string, string>;
let assignedReviewerHeaders: Record<string, string>;

beforeEach(async () => {
  const [owner] = await testDb
    .insert(user)
    .values({
      id: "committee-test-admin",
      name: "Committee Test Admin",
      email: "committee-test-admin@andrew.cmu.edu",
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const cycles = await testDb
    .insert(recruitmentCycle)
    .values([
      {
        slug: "committee-current",
        name: "Current Recruitment",
        status: "reviewing",
        opensAt: past,
        closesAt: future,
        createdBy: owner!.id,
        createdAt: now,
        updatedAt: now,
      },
      {
        slug: "committee-previous",
        name: "Previous Recruitment",
        status: "archived",
        opensAt: new Date(past.getTime() - 1000),
        createdBy: owner!.id,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .returning({ id: recruitmentCycle.id, slug: recruitmentCycle.slug });
  cycleId = cycles.find((row) => row.slug === "committee-current")!.id;
  otherCycleId = cycles.find((row) => row.slug === "committee-previous")!.id;

  const teams = await testDb
    .insert(team)
    .values([
      { slug: "committee-labrador", name: "Labrador", createdAt: now, updatedAt: now },
      { slug: "committee-design", name: "Design", createdAt: now, updatedAt: now },
    ])
    .returning({ id: team.id, slug: team.slug });
  teamId = teams.find((row) => row.slug === "committee-labrador")!.id;
  otherTeamId = teams.find((row) => row.slug === "committee-design")!.id;

  const openings = await testDb
    .insert(recruitmentOpening)
    .values([
      { cycleId, teamId, status: "open", opensAt: past, createdAt: now, updatedAt: now },
      { cycleId: otherCycleId, teamId, status: "closed", createdAt: now, updatedAt: now },
    ])
    .returning({ id: recruitmentOpening.id, cycleId: recruitmentOpening.cycleId });
  const currentOpeningId = openings.find((row) => row.cycleId === cycleId)!.id;

  const applicant = await seedApplicant("committee-applicant");
  const [profile] = await testDb
    .insert(candidateProfile)
    .values({ userId: applicant.andrewId, cycleId, createdAt: now, updatedAt: now })
    .returning({ id: candidateProfile.id });
  const [created] = await testDb
    .insert(application)
    .values({
      candidateProfileId: profile!.id,
      openingId: currentOpeningId,
      teamId,
      status: "submitted",
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: application.id });
  applicationId = created!.id;

  headers = await seedAdversaries({ teamId, otherTeamId, cycleId, otherCycleId });
  questionEditorHeaders = (
    await seedStaff("committee-question-editor", {
      role: "question_editor",
      teamId,
      cycleId,
    })
  ).headers;
  const assignedReviewer = await seedStaff("committee-assigned-reviewer", {
    role: "reviewer",
    teamId,
    cycleId,
  });
  assignedReviewerHeaders = assignedReviewer.headers;
  const [assignment] = await testDb
    .insert(reviewAssignment)
    .values({
      applicationId,
      teamId,
      reviewerId: assignedReviewer.andrewId,
      assignedBy: owner!.id,
      status: "assigned",
      assignedAt: now,
    })
    .returning({ id: reviewAssignment.id });
  const [activeRubric] = await testDb
    .insert(rubric)
    .values({
      openingId: currentOpeningId,
      teamId,
      version: 1,
      status: "active",
      createdBy: owner!.id,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: rubric.id });
  await testDb.insert(review).values({
    assignmentId: assignment!.id,
    applicationId,
    reviewerId: assignedReviewer.andrewId,
    teamId,
    rubricId: activeRubric!.id,
    status: "submitted",
    recommendation: "strong_yes",
    confidence: "high",
    comments: "Private peer review must never be returned by this endpoint.",
    submittedAt: now,
    createdAt: now,
    updatedAt: now,
  });
});

describe("committee applicant visibility", () => {
  it("hides the list from no-grant, wrong-team, wrong-cycle, and question-editor callers", async () => {
    const invisible: Adversary[] = [
      "applicant",
      "keycloakAdmin",
      "otherCycle",
      "revoked",
      "expired",
    ];
    for (const adversary of invisible) {
      const response = await request(app)
        .get(`/v1/cycles/${cycleId}/teams/${teamId}/applications`)
        .set(headers[adversary]);
      expect(response.status, adversary).toBe(404);
      expect(response.body).not.toHaveProperty("applicantName");
    }
    const questionEditor = await request(app)
      .get(`/v1/cycles/${cycleId}/teams/${teamId}/applications`)
      .set(questionEditorHeaders);
    expect(questionEditor.status).toBe(404);
    for (const adversary of ["otherTeam", "reviewer"] as const) {
      const empty = await request(app)
        .get(`/v1/cycles/${cycleId}/teams/${teamId}/applications`)
        .set(headers[adversary]);
      expect(empty.status, adversary).toBe(200);
      expect(empty.body).toEqual([]);
    }
    const noGrant = await request(app).get(`/v1/cycles/${cycleId}/teams/${teamId}/applications`);
    expect(noGrant.status).toBe(401);
  });

  it("returns applications in an explicitly selected Reviewing cycle", async () => {
    const response = await request(app)
      .get(`/v1/cycles/${cycleId}/teams/${teamId}/applications`)
      .set(headers.director);
    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0]).toMatchObject({ applicationId, applicantName: "committee-applicant" });

    const wrongCycle = await request(app)
      .get(`/v1/cycles/${otherCycleId}/teams/${teamId}/applications`)
      .set(headers.director);
    expect(wrongCycle.status).toBe(404);
  });

  it("limits reviewers to assigned applicants and omits assignment names and counts", async () => {
    const response = await request(app)
      .get(`/v1/cycles/${cycleId}/teams/${teamId}/applications`)
      .set(assignedReviewerHeaders);
    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0]).toMatchObject({
      applicationId,
      completedReviews: null,
      assignedReviewers: null,
      assignedReviewerNames: null,
    });
    expect(JSON.stringify(response.body)).not.toContain("committee-assigned-reviewer");
  });

  it("returns 404 for a wrong-team detail id and exposes no peer review payload", async () => {
    const unauthorized = await request(app)
      .get(`/v1/applications/${applicationId}`)
      .set(headers.otherTeam);
    expect(unauthorized.status).toBe(404);
    const wrongCycle = await request(app)
      .get(`/v1/applications/${applicationId}`)
      .set(headers.otherCycle);
    expect(wrongCycle.status).toBe(404);
    for (const adversary of [
      "applicant",
      "keycloakAdmin",
      "reviewer",
      "revoked",
      "expired",
    ] as const) {
      const response = await request(app)
        .get(`/v1/applications/${applicationId}`)
        .set(headers[adversary]);
      expect(response.status, adversary).toBe(404);
    }
    const editor = await request(app)
      .get(`/v1/applications/${applicationId}`)
      .set(questionEditorHeaders);
    expect(editor.status).toBe(404);

    const authorized = await request(app)
      .get(`/v1/applications/${applicationId}`)
      .set(headers.director);
    expect(authorized.status).toBe(200);
    expect(authorized.body).toMatchObject({ applicationId, applicantName: "committee-applicant" });
    expect(authorized.body).not.toHaveProperty("reviews");
    expect(authorized.body).not.toHaveProperty("comments");
    expect(JSON.stringify(authorized.body)).not.toContain("Private peer review");

    const reviewer = await request(app)
      .get(`/v1/applications/${applicationId}`)
      .set(assignedReviewerHeaders);
    expect(reviewer.status).toBe(200);
    expect(reviewer.body.reviewerAssignments).toBeNull();
    expect(reviewer.body).not.toHaveProperty("reviews");
    expect(JSON.stringify(reviewer.body)).not.toContain("Private peer review");
  });
});

describe("manual reviewer assignment", () => {
  function assign(auth: Record<string, string>, reviewerId: string, target = applicationId) {
    return request(app)
      .post(`/v1/cycles/${cycleId}/teams/${teamId}/applications/${target}/reviewers`)
      .set(auth)
      .send({ reviewerId, criteria: ["Motivation", "Collaboration"] });
  }

  it("blocks helpers, applicants, other committees, stale grants and self-review", async () => {
    for (const auth of [
      headers.applicant,
      headers.otherTeam,
      headers.otherCycle,
      headers.revoked,
      headers.expired,
      questionEditorHeaders,
      assignedReviewerHeaders,
    ]) {
      expect((await assign(auth, "committee-test-admin")).status).toBe(404);
    }
    expect((await assign(headers.director, "committee-applicant")).status).toBe(409);
  });

  it("grants access to one assignment, uses the published rubric and refuses duplicates", async () => {
    const grader = await seedApplicant("grader");
    const [opening] = await testDb
      .insert(recruitmentOpening)
      .values({ cycleId, teamId: otherTeamId, status: "closed", createdAt: now, updatedAt: now })
      .returning();
    const director = await seedStaff("second-director", {
      role: "committee_director",
      teamId: otherTeamId,
      cycleId,
    });
    const [profile] = await testDb.select().from(candidateProfile);
    const [submitted] = await testDb
      .insert(application)
      .values({
        teamId: otherTeamId,
        candidateProfileId: profile!.id,
        openingId: opening!.id,
        status: "submitted",
        submittedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const path = `/v1/cycles/${cycleId}/teams/${otherTeamId}/applications/${submitted!.id}/reviewers`;
    const body = { reviewerId: grader.andrewId, criteria: ["Motivation", "Collaboration"] };
    expect((await request(app).post(path).set(headers.director).send(body)).status).toBe(404);
    expect(
      (
        await request(app)
          .post(path)
          .set(director.headers)
          .send({ ...body, criteria: [] })
      ).status,
    ).toBe(409);
    const [published] = await testDb
      .insert(rubric)
      .values({
        openingId: opening!.id,
        teamId: otherTeamId,
        version: 1,
        status: "active",
        createdBy: director.andrewId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await testDb.insert(rubricCriterion).values(
      body.criteria.map((name, index) => ({
        rubricId: published!.id,
        name,
        position: index + 1,
        minimumScore: 1,
        maximumScore: 5,
      })),
    );
    const result = await request(app).post(path).set(director.headers).send(body);
    expect(result.status).toBe(200);
    expect((await request(app).post(path).set(director.headers).send(body)).status).toBe(409);
    const queue = await request(app)
      .get(`/v1/cycles/${cycleId}/review/assignments`)
      .set(grader.headers);
    expect(queue.status).toBe(200);
    expect(queue.body).toEqual([
      expect.objectContaining({ assignmentId: result.body.assignmentId }),
    ]);
    const detail = await request(app)
      .get(`/v1/cycles/${cycleId}/review/assignments/${result.body.assignmentId}`)
      .set(grader.headers);
    expect(detail.status).toBe(200);
    expect(detail.body.rubric.criteria).toEqual(
      ["Motivation", "Collaboration"].map((name) =>
        expect.objectContaining({ name, minimumScore: 1, maximumScore: 5 }),
      ),
    );
  });
});

describe("committee ranking access", () => {
  it("hides the aggregate and its writes outside the director's committee and cycle", async () => {
    const url = `/v1/cycles/${cycleId}/teams/${teamId}/rankings`;
    for (const caller of [
      headers.applicant,
      headers.otherCycle,
      headers.otherTeam,
      headers.revoked,
      headers.expired,
      assignedReviewerHeaders,
      questionEditorHeaders,
    ]) {
      await request(app).get(url).set(caller).expect(404);
      await request(app).patch(url).set(caller).send({ requiredReads: 0 }).expect(404);
      await request(app)
        .post(url + "/snapshots")
        .set(caller)
        .expect(404);
    }
    const unchanged = await request(app).get(url).set(headers.director).expect(200);
    expect(unchanged.body).toMatchObject({ requiredReads: 3, snapshots: [] });
  });
});

describe("committee review distribution", () => {
  it("freezes the published rubric after applications open", async () => {
    const path = "/v1/cycles/" + cycleId + "/teams/" + teamId + "/rubric";
    const result = await request(app).get(path).set(headers.director).expect(200);
    expect(result.body).toMatchObject({ locked: true, version: 1 });
    await request(app)
      .post(path)
      .set(headers.director)
      .send({ version: 1, criteria: [{ name: "Replacement", description: "", weight: 1 }] })
      .expect(409);
  });
  it("previews without writing, checks permission and rejects replay", async () => {
    const path = "/v1/cycles/" + cycleId + "/teams/" + teamId + "/distribution";
    const grader = await seedApplicant("grader");
    const body = {};
    await request(app)
      .put(path.replace("distribution", "matching"))
      .set(headers.director)
      .send({
        reads: 3,
        policy: {
          pools: [
            {
              label: "Reviewers",
              reviewerIds: [
                "grader",
                "GRADER",
                "committee-applicant",
                "committee-assigned-reviewer",
              ],
            },
          ],
          atLeastFrom: [],
          keepApart: [],
          maxPerReviewer: null,
          dueAt: null,
        },
      })
      .expect(200);
    for (const auth of [
      headers.applicant,
      headers.otherTeam,
      headers.otherCycle,
      assignedReviewerHeaders,
    ]) {
      await request(app).post(path).set(auth).send(body).expect(404);
    }
    const preview = await request(app).post(path).set(headers.director).send(body).expect(200);
    expect(preview.body).toMatchObject({
      applied: false,
      target: 3,
      unfilled: 1,
      shortApplications: 1,
      additions: [{ applicationId, reviewerId: "grader" }],
    });
    expect(await testDb.select().from(reviewAssignment)).toHaveLength(1);
    const confirm = { ...body, token: preview.body.token };
    const saved = await request(app).post(path).set(headers.director).send(confirm).expect(200);
    expect(saved.body).toEqual({ ...preview.body, applied: true });
    await request(app).post(path).set(headers.director).send(confirm).expect(409);
    expect(await testDb.select().from(reviewAssignment)).toHaveLength(2);
    const queue = await request(app)
      .get("/v1/cycles/" + cycleId + "/review/assignments")
      .set(grader.headers)
      .expect(200);
    expect(queue.body).toHaveLength(1);
  });
  it("balances loads without duplicates and respects excluded pairs", () => {
    const applications = Array.from({ length: 30 }, (_, i) => ({
      applicationId: String(i),
      applicantId: "candidate",
    }));
    const pool = {
      ...NO_MATCHING_POLICY,
      pools: [{ label: "Reviewers", reviewerIds: ["a", "b", "c", "d"] }],
    };
    const plan = planDistribution("seed", 2, pool, applications, []);
    expect(plan.loads.map((r) => r.added)).toEqual([15, 15, 15, 15]);
    expect(new Set(plan.additions.map((r) => r.applicationId + ":" + r.reviewerId)).size).toBe(60);
    const existing = [
      { applicationId: "0", reviewerId: "a", status: "submitted" },
      { applicationId: "0", reviewerId: "b", status: "conflicted" },
      { applicationId: "0", reviewerId: "c", status: "cancelled" },
    ];
    const constrained = planDistribution(
      "seed",
      3,
      pool,
      [{ applicationId: "0", applicantId: "d" }],
      existing,
    );
    expect(constrained.additions).toEqual([{ applicationId: "0", reviewerId: "c" }]);
    expect(constrained.unfilled).toBe(1);
    expect(planDistribution("seed", 0, pool, applications, []).additions).toHaveLength(0);
  });
});
