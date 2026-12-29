/**
 * The test cycle over HTTP (ADR 0014).
 *
 * Every suite here runs with a real cycle beside the test one, holding a real
 * applicant. The question each asks is whether anything done in the test cycle
 * can reach that applicant, or be reached by somebody without developer access.
 */
import {
  application,
  auditEvent,
  candidateProfile,
  notificationOutbox,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
  reviewAssignment,
  sandboxViewAs,
  team,
} from "@recruit/db/schema";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { authHeader, seedApplicant, seedDeveloper, seedDirector, seedStaff } from "./fixtures.ts";
import { testDb } from "./harness.ts";

type Headers = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;
const now = new Date();
const at = { createdAt: now, updatedAt: now };
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const real = { cycleId: "", teamId: "", applicationId: "" };
let dev: Headers;

const get = (path: string, headers: Headers) =>
  request(app)
    .get("/v1" + path)
    .set(headers);
const post = (path: string, headers: Headers, body: object = {}) =>
  request(app)
    .post("/v1" + path)
    .set(headers)
    .send(body);
const put = (path: string, headers: Headers, body: object) =>
  request(app)
    .put("/v1" + path)
    .set(headers)
    .send(body);
const remove = (path: string, headers: Headers) =>
  request(app)
    .delete("/v1" + path)
    .set(headers);

type State = {
  cycle: {
    id: string;
    status: string;
    now: string;
    dateChanged: boolean;
    closesAt: string;
    reviewClosesAt: string;
    teams: { id: string; name: string }[];
  };
  view: { role: string; teamId: string | null } | null;
};
async function make(stage: "before" | "open" | "reviewing"): Promise<State> {
  const made = await post("/sandbox/reset", dev, { stage });
  expect(made.status).toBe(200);
  return made.body as State;
}
const viewAs = (role: string, teamId?: string) =>
  put("/sandbox/view", dev, { role, ...(teamId ? { teamId } : {}) });

beforeEach(async () => {
  dev = (await seedDeveloper("dev")).headers;
  const [cycle] = await testDb
    .insert(recruitmentCycle)
    .values({
      slug: "fall",
      name: "Fall",
      status: "open",
      opensAt: new Date(Date.now() - DAY),
      closesAt: new Date(Date.now() + 10 * DAY),
      createdBy: "dev",
      ...at,
    })
    .returning();
  const [committee] = await testDb
    .insert(team)
    .values({ slug: "labrador", name: "Labrador", ...at })
    .returning();
  const [opening] = await testDb
    .insert(recruitmentOpening)
    .values({ cycleId: cycle!.id, teamId: committee!.id, status: "open", ...at })
    .returning();
  const person = await seedApplicant("privateperson");
  const [profile] = await testDb
    .insert(candidateProfile)
    .values({ userId: person.andrewId, cycleId: cycle!.id, ...at })
    .returning();
  const [submitted] = await testDb
    .insert(application)
    .values({
      candidateProfileId: profile!.id,
      openingId: opening!.id,
      teamId: committee!.id,
      status: "submitted",
      submittedAt: now,
      ...at,
    })
    .returning();
  Object.assign(real, {
    cycleId: cycle!.id,
    teamId: committee!.id,
    applicationId: submitted!.id,
  });
});

describe("who can use the test cycle", () => {
  it("is developers, and to everybody else it does not exist", async () => {
    const { cycle } = await make("reviewing");
    const [first] = cycle.teams;
    const keycloakAdmin = await seedApplicant("kcadmin");
    const people: Record<string, Headers> = {
      "organization admin": (await seedStaff("owner", { role: "org_admin" })).headers,
      "Director of ScottyLabs": (await seedDirector("director")).headers,
      "Keycloak admin": authHeader({
        sub: `${keycloakAdmin.andrewId}-sub`,
        groups: [process.env["ADMIN_GROUP"]!],
      }),
      "real committee director": (
        await seedStaff("labdirector", {
          role: "committee_director",
          teamId: real.teamId,
          cycleId: real.cycleId,
        })
      ).headers,
      // Even one holding a grant that names the test committee.
      "somebody with a grant in it": (
        await seedStaff("stray", {
          role: "committee_director",
          teamId: first!.id,
          cycleId: cycle.id,
        })
      ).headers,
      student: (await seedApplicant("student")).headers,
      "former developer": (await seedDeveloper("former", { revokedAt: now })).headers,
    };
    const applications = `/cycles/${cycle.id}/teams/${first!.id}/applications`;
    for (const [who, headers] of Object.entries(people)) {
      expect((await get("/sandbox", headers)).status, who).toBe(404);
      expect((await post("/sandbox/reset", headers, { stage: "open" })).status, who).toBe(404);
      expect((await put("/sandbox/date", headers, { date: null })).status, who).toBe(404);
      expect((await put("/sandbox/view", headers, { role: "applicant" })).status, who).toBe(404);
      expect((await remove("/sandbox", headers)).status, who).toBe(404);
      expect((await get(applications, headers)).status, who).toBe(404);
      const openings = await get(`/admin/cycles/${cycle.id}/openings`, headers);
      expect(openings.status === 404 || openings.body.length === 0, who).toBe(true);
      const transition = `/admin/cycles/${cycle.id}/transition`;
      expect((await post(transition, headers, { status: "closed" })).status, who).toBe(404);
      const me = await get("/me", headers).expect(200);
      expect(JSON.stringify(me.body), who).not.toContain(cycle.id);
      const cycles = await get("/admin/cycles", headers);
      expect(JSON.stringify(cycles.body), who).not.toContain(cycle.id);
      const teams = await get("/admin/teams", headers);
      expect(JSON.stringify(teams.body), who).not.toContain(first!.id);
      const current = await get("/cycles/current", headers).expect(200);
      expect(current.body.slug, who).toBe("fall");
    }
  });

  it("is run by a developer, who still can't open a real application", async () => {
    const { cycle } = await make("reviewing");
    const [first] = cycle.teams;
    const applicants = await get(`/cycles/${cycle.id}/teams/${first!.id}/applications`, dev);
    expect(applicants.status).toBe(200);
    expect(applicants.body.length).toBeGreaterThan(5);

    // The real cycle and team, mixed every way with the test ones.
    for (const [cycleId, teamId] of [
      [real.cycleId, real.teamId],
      [cycle.id, real.teamId],
      [real.cycleId, first!.id],
    ]) {
      const response = await get(`/cycles/${cycleId}/teams/${teamId}/applications`, dev);
      expect(JSON.stringify(response.body)).not.toContain("privateperson");
      expect(response.status === 404 || response.body.length === 0).toBe(true);
    }
    await get(`/applications/${real.applicationId}`, dev).expect(404);

    const me = await get("/me", dev).expect(200);
    expect(me.body.testCycle).toMatchObject({ id: cycle.id, view: null });
    expect(me.body.staffCycles.map((row: { id: string }) => row.id)).toContain(cycle.id);
    const cycles = await get("/admin/cycles", dev).expect(200);
    expect(cycles.body).toHaveLength(2);
    // Committees in setup are for real cycles, so the test ones stay out of the way.
    const teams = await get("/admin/teams", dev).expect(200);
    expect(teams.body).toHaveLength(1);
  });
});

describe("viewing as a role", () => {
  it("gives a reviewer something to read, and only that", async () => {
    const { cycle } = await make("reviewing");
    const [first, second] = cycle.teams;
    await viewAs("reviewer", first!.id).expect(200);
    const queue = await get(`/cycles/${cycle.id}/review/assignments`, dev).expect(200);
    expect(queue.body).toHaveLength(3);
    const detail = await get(
      `/cycles/${cycle.id}/review/assignments/${queue.body[0].assignmentId}`,
      dev,
    ).expect(200);
    // The fictional reviewers have finished theirs, and a real reviewer would not be shown it.
    expect(detail.body.peerReviews).toEqual([]);
    for (const { id } of [first!, second!])
      await get(`/cycles/${cycle.id}/teams/${id}/decisions`, dev).expect(404);
    await post(`/admin/cycles/${cycle.id}/transition`, dev, { status: "closed" }).expect(404);

    // Starting again hands out nothing more.
    await viewAs("reviewer", first!.id).expect(200);
    expect(
      (await get(`/cycles/${cycle.id}/review/assignments`, dev).expect(200)).body,
    ).toHaveLength(3);
  });

  it("gives a committee director one test committee, not the other", async () => {
    const { cycle } = await make("reviewing");
    const [first, second] = cycle.teams;
    await viewAs("committee_director", first!.id).expect(200);
    await get(`/cycles/${cycle.id}/teams/${first!.id}/decisions`, dev).expect(200);
    await get(`/cycles/${cycle.id}/teams/${second!.id}/decisions`, dev).expect(404);
    await get(`/cycles/${cycle.id}/decisions`, dev).expect(404);
  });

  it("suspends real work until it stops, and can always be stopped", async () => {
    const { cycle } = await make("open");
    // A developer who really does direct a committee.
    await testDb.insert(permissionGrant).values({
      userId: "dev",
      role: "committee_director",
      scope: "team",
      teamId: real.teamId,
      cycleId: real.cycleId,
      grantedBy: "dev",
      createdAt: now,
    });
    const applicants = `/cycles/${real.cycleId}/teams/${real.teamId}/applications`;
    await get(applicants, dev).expect(200);

    for (const role of ["applicant", "committee_director"]) {
      await viewAs(role, role === "applicant" ? undefined : cycle.teams[0]!.id).expect(200);
      await get(applicants, dev).expect(404);
      await get(`/applications/${real.applicationId}`, dev).expect(404);
      await get("/admin/cycles", dev).expect(404);
      await post("/admin/teams", dev, { slug: "new", name: "New" }).expect(404);
      const me = await get("/me", dev).expect(200);
      expect(me.body).toMatchObject({
        adminSetup: false,
        staff: role !== "applicant",
        staffCycles: role === "applicant" ? [] : [{ id: cycle.id }],
        testCycle: { view: { role } },
      });
    }
    await remove("/sandbox/view", dev).expect(204);
    await get(applicants, dev).expect(200);
    const events = await testDb
      .select({ action: auditEvent.action })
      .from(auditEvent)
      .where(eq(auditEvent.subjectType, "sandbox_view_as"));
    expect(events.map((row) => row.action).sort()).toEqual([
      "sandbox.view_as_started",
      "sandbox.view_as_started",
      "sandbox.view_as_stopped",
      "sandbox.view_as_stopped",
    ]);
  });

  it("counts for nothing once developer access ends, in either direction", async () => {
    const { cycle } = await make("reviewing");
    const [first] = cycle.teams;
    await viewAs("committee_director", first!.id).expect(200);
    await testDb
      .update(permissionGrant)
      .set({ revokedAt: now })
      .where(and(eq(permissionGrant.userId, "dev"), eq(permissionGrant.role, "developer")));
    expect(await testDb.select().from(sandboxViewAs)).toHaveLength(1);
    await get(`/cycles/${cycle.id}/teams/${first!.id}/applications`, dev).expect(404);
    const me = await get("/me", dev).expect(200);
    expect(me.body).not.toHaveProperty("testCycle");
    expect((await get("/cycles/current", dev).expect(200)).body.slug).toBe("fall");
  });

  it("refuses a real committee", async () => {
    await make("open");
    await viewAs("reviewer", real.teamId).expect(422);
    await viewAs("reviewer").expect(422);
    expect(await testDb.select().from(sandboxViewAs)).toEqual([]);
  });
});

describe("applying in the test cycle", () => {
  it("moves the applicant pages there and back, and emails nobody", async () => {
    const { cycle } = await make("open");
    expect((await get("/cycles/current", dev).expect(200)).body.slug).toBe("fall");
    await viewAs("applicant").expect(200);
    expect((await get("/cycles/current", dev).expect(200)).body.name).toBe("Test cycle");
    expect((await request(app).get("/v1/cycles/current").expect(200)).body.slug).toBe("fall");

    const openings = await get("/openings", dev).expect(200);
    expect(openings.body).toHaveLength(2);
    const started = await post("/me/applications", dev, {
      openingId: openings.body[0].openingId,
    }).expect(201);
    const { applicationId } = started.body;
    const draft = (path: string, answers: Record<string, unknown>) =>
      request(app)
        .patch("/v1/me/" + path)
        .set(dev)
        .send({
          revision: 0,
          answers: Object.entries(answers).map(([questionKey, value]) => ({ questionKey, value })),
        });
    await draft("common-response/draft", {
      "full-name": "Dev",
      major: "Testing",
      "graduation-year": 2029,
      "interest-area": "Software",
      motivation: "Trying it out.",
    }).expect(200);
    await draft(`applications/${applicationId}/draft`, {
      "why-this-committee": "Trying it out.",
      skills: ["Building"],
    }).expect(200);
    await post("/me/submissions", dev, {
      idempotencyKey: "one",
      applicationIds: [applicationId],
    }).expect(200);
    expect(await testDb.select().from(notificationOutbox)).toEqual([]);

    await remove("/sandbox/view", dev).expect(204);
    expect((await get("/me/applications", dev).expect(200)).body).toEqual([]);
    const [profile] = await testDb
      .select({ cycleId: candidateProfile.cycleId })
      .from(candidateProfile)
      .innerJoin(application, eq(application.candidateProfileId, candidateProfile.id))
      .where(eq(application.id, applicationId));
    expect(profile!.cycleId).toBe(cycle.id);
  });

  it("keeps the test questions from everybody else", async () => {
    const { cycle } = await make("open");
    const forms = await get(`/cycles/${cycle.id}/forms`, dev).expect(200);
    const student = await seedApplicant("student");
    const formId = forms.body[0].formId;
    await get(`/forms/${formId}/published`, dev).expect(200);
    await get(`/forms/${formId}/published`, student.headers).expect(404);
  });
});

describe("the date in the test cycle", () => {
  it("opens, closes and ends reviewing, without moving a real deadline", async () => {
    const { cycle } = await make("open");
    await viewAs("applicant").expect(200);
    const accepting = async (headers: Headers) =>
      (await get("/openings", headers).expect(200)).body.map(
        (row: { accepting: boolean }) => row.accepting,
      );
    const student = await seedApplicant("student");
    expect(await accepting(dev)).toEqual([true, true]);

    const later = await put("/sandbox/date", dev, { date: inDays(15) }).expect(200);
    expect(later.body.cycle.dateChanged).toBe(true);
    expect(Math.abs(Date.parse(later.body.cycle.now) - Date.parse(inDays(15)))).toBeLessThan(5000);
    expect(await accepting(dev)).toEqual([false, false]);
    // The real cycle closes in ten days, so a leaked clock would have closed it too.
    expect(await accepting(student.headers)).toEqual([true]);

    // Before it opened, applicants see no cycle at all.
    await put("/sandbox/date", dev, { date: inDays(-30) }).expect(200);
    await get("/cycles/current", dev).expect(404);

    const back = await put("/sandbox/date", dev, { date: null }).expect(200);
    expect(back.body.cycle.dateChanged).toBe(false);
    expect(await accepting(dev)).toEqual([true, true]);
    const events = await testDb
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.action, "sandbox.date_changed"));
    expect(events).toHaveLength(3);
    expect(events.every((row) => Math.abs(row.createdAt.getTime() - Date.now()) < 60_000)).toBe(
      true,
    );
    expect(events[0]!.cycleId).toBe(cycle.id);
  });

  it("lets a cycle be opened once its day comes", async () => {
    const { cycle } = await make("before");
    const openings = await get(`/admin/cycles/${cycle.id}/openings`, dev).expect(200);
    const open = `/admin/cycles/${cycle.id}/openings/${openings.body[0].openingId}/transition`;
    await post(open, dev, { status: "open" }).expect(422);
    await put("/sandbox/date", dev, { date: inDays(8) }).expect(200);
    await post(open, dev, { status: "open" }).expect(200);
    await post(`/admin/cycles/${cycle.id}/transition`, dev, { status: "open" }).expect(200);
  });

  it("stops reviews at their deadline", async () => {
    const { cycle } = await make("reviewing");
    await viewAs("reviewer", cycle.teams[0]!.id).expect(200);
    const queue = await get(`/cycles/${cycle.id}/review/assignments`, dev).expect(200);
    const path = `/v1/cycles/${cycle.id}/review/assignments/${queue.body[0].assignmentId}/draft`;
    const blank = { scores: [], recommendation: null, confidence: null, comments: "Reading." };
    await request(app).patch(path).set(dev).send(blank).expect(200);
    await put("/sandbox/date", dev, { date: inDays(15) }).expect(200);
    const late = await request(app).patch(path).set(dev).send(blank);
    expect(late.status).toBe(409);
    expect(late.body.message).toMatch(/deadline has passed/);
  });

  it("never extends anybody's access", async () => {
    await make("open");
    await put("/sandbox/date", dev, { date: inDays(-200) }).expect(200);
    await testDb
      .update(permissionGrant)
      .set({ createdAt: new Date(Date.now() - 9 * DAY), expiresAt: new Date(Date.now() - 1000) })
      .where(eq(permissionGrant.userId, "dev"));
    await get("/sandbox", dev).expect(404);
  });

  it("refuses nonsense", async () => {
    await put("/sandbox/date", dev, { date: inDays(1) }).expect(409);
    await make("open");
    await put("/sandbox/date", dev, { date: "soon" }).expect(422);
    await put("/sandbox/date", dev, { date: inDays(365 * 6) }).expect(422);
  });
});

describe("work inside the test cycle", () => {
  it("goes to developers and made-up reviewers, never to a real committee member", async () => {
    const { cycle } = await make("reviewing");
    const [first] = cycle.teams;
    await seedApplicant("member");
    const applicants = await get(`/cycles/${cycle.id}/teams/${first!.id}/applications`, dev);
    const waiting = applicants.body.find(
      (row: { status: string }) => row.status === "under_review",
    );
    const path = `/cycles/${cycle.id}/teams/${first!.id}/applications/${waiting.applicationId}/reviewers`;
    const refused = await post(path, dev, { reviewerId: "member", criteria: [] });
    expect(refused.status).toBe(422);
    expect(refused.body.message).toMatch(/Only developers/);
    await post("/grants", dev, {
      userId: "member",
      role: "reviewer",
      teamId: first!.id,
      cycleId: cycle.id,
    }).expect(422);
    await post(`/teams/${first!.id}/invitations`, dev, {
      email: "member@andrew.cmu.edu",
      cycleId: cycle.id,
      roles: ["reviewer"],
    }).expect(409);
    const status = (await post(path, dev, { reviewerId: "dev", criteria: [] })).status;
    expect(status).toBeLessThan(300);
    const held = await testDb
      .select()
      .from(reviewAssignment)
      .where(eq(reviewAssignment.reviewerId, "dev"));
    expect(held).toHaveLength(1);
  });

  it("can be started over or thrown away, leaving real data alone", async () => {
    const before = await make("reviewing");
    await viewAs("reviewer", before.cycle.teams[0]!.id).expect(200);
    const after = await make("open");
    expect(after.cycle.id).not.toBe(before.cycle.id);
    expect(after.view).toBeNull();
    await remove("/sandbox", dev).expect(204);
    expect((await get("/sandbox", dev).expect(200)).body).toEqual({ cycle: null, view: null });
    expect(await testDb.select().from(recruitmentCycle)).toHaveLength(1);
    const [untouched] = await testDb.select().from(application);
    expect(untouched).toMatchObject({ id: real.applicationId, status: "submitted" });
    const actions = (await testDb.select().from(auditEvent)).map((row) => row.action);
    expect(actions).toContain("sandbox.reset");
    expect(actions).toContain("sandbox.deleted");
  });
});
