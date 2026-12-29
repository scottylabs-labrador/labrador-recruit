/**
 * The five roles of ADR 0013, over HTTP.
 *
 * Mostly about two of them. A developer changes settings everywhere and must
 * never reach a real applicant, so every route in the API is listed here as one
 * a developer may use, one they must be refused, or one that is nobody's staff
 * power. A route in none of the three fails the suite. The Director of
 * ScottyLabs reads every committee by holding the office, and changes nothing
 * that carries somebody else's name.
 */
import { readFileSync } from "node:fs";

import {
  application,
  auditEvent,
  candidateProfile,
  file,
  form,
  invitation,
  leadership,
  permissionGrant,
  recruitDirector,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  rubric,
  team,
} from "@recruit/db/schema";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

import { app } from "../src/app.ts";
import { authHeader, seedApplicant, seedDeveloper, seedDirector, seedStaff } from "./fixtures.ts";
import { testDb } from "./harness.ts";

type Headers = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;
const now = new Date();
const past = new Date(Date.now() - DAY);
const future = new Date(Date.now() + 14 * DAY);
const at = { createdAt: now, updatedAt: now };
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const ids = {
  cycleId: "",
  teamId: "",
  otherTeamId: "",
  openingId: "",
  formId: "",
  applicationId: "",
  assignmentId: "",
  fileId: "",
  grantId: "",
  id: "",
};
let owner: Headers;
let reviewerId: string;

beforeEach(async () => {
  const staff = await seedStaff("owner", { role: "org_admin" });
  owner = staff.headers;
  const [cycle] = await testDb
    .insert(recruitmentCycle)
    .values({
      slug: "roles",
      name: "Roles",
      status: "reviewing",
      opensAt: past,
      closesAt: future,
      createdBy: staff.andrewId,
      ...at,
    })
    .returning();
  ids.cycleId = cycle!.id;
  const teams = await testDb
    .insert(team)
    .values([
      { slug: "labrador", name: "Labrador", ...at },
      { slug: "design", name: "Design", ...at },
    ])
    .returning();
  ids.teamId = teams.find((row) => row.slug === "labrador")!.id;
  ids.otherTeamId = teams.find((row) => row.slug === "design")!.id;
  const [opening] = await testDb
    .insert(recruitmentOpening)
    .values([
      { cycleId: ids.cycleId, teamId: ids.teamId, status: "open", opensAt: past, ...at },
      { cycleId: ids.cycleId, teamId: ids.otherTeamId, status: "open", opensAt: past, ...at },
    ])
    .returning();
  ids.openingId = opening!.id;
  const [committeeForm] = await testDb
    .insert(form)
    .values({
      cycleId: ids.cycleId,
      teamId: ids.teamId,
      openingId: ids.openingId,
      kind: "committee",
      title: "Labrador questions",
      ...at,
    })
    .returning();
  ids.formId = committeeForm!.id;

  const applicant = await seedApplicant("privateperson");
  const [profile] = await testDb
    .insert(candidateProfile)
    .values({ userId: applicant.andrewId, cycleId: ids.cycleId, ...at })
    .returning();
  const [submitted] = await testDb
    .insert(application)
    .values({
      candidateProfileId: profile!.id,
      openingId: ids.openingId,
      teamId: ids.teamId,
      status: "under_review",
      submittedAt: now,
      ...at,
    })
    .returning();
  ids.applicationId = submitted!.id;
  const [resume] = await testDb
    .insert(file)
    .values({
      ownerUserId: applicant.andrewId,
      applicationId: ids.applicationId,
      objectKey: "roles/resume",
      originalFilename: "privateperson.pdf",
      mimeType: "application/pdf",
      sizeBytes: 10,
      status: "committed",
      createdAt: now,
      committedAt: now,
    })
    .returning();
  ids.fileId = resume!.id;

  reviewerId = (
    await seedStaff("labreviewer", {
      role: "reviewer",
      teamId: ids.teamId,
      cycleId: ids.cycleId,
    })
  ).andrewId;
  const [assigned] = await testDb
    .insert(reviewAssignment)
    .values({
      applicationId: ids.applicationId,
      teamId: ids.teamId,
      reviewerId,
      assignedBy: staff.andrewId,
      status: "assigned",
      assignedAt: now,
    })
    .returning();
  ids.assignmentId = assigned!.id;
  const [criteria] = await testDb
    .insert(rubric)
    .values({
      openingId: ids.openingId,
      teamId: ids.teamId,
      version: 1,
      status: "active",
      createdBy: staff.andrewId,
      ...at,
    })
    .returning();
  await testDb.insert(review).values({
    assignmentId: ids.assignmentId,
    applicationId: ids.applicationId,
    reviewerId,
    teamId: ids.teamId,
    rubricId: criteria!.id,
    status: "submitted",
    recommendation: "yes",
    confidence: "high",
    submittedAt: now,
    ...at,
  });
  const [grant] = await testDb
    .select()
    .from(permissionGrant)
    .where(eq(permissionGrant.userId, reviewerId));
  ids.grantId = grant!.id;
  ids.id = grant!.id;
});

const APPLICATIONS = "/cycles/{cycleId}/teams/{teamId}/applications";
const DECISIONS = "/cycles/{cycleId}/teams/{teamId}/decisions";
const RANKINGS = "/cycles/{cycleId}/teams/{teamId}/rankings";
const REVIEWS = "/cycles/{cycleId}/review/assignments";
const emptyReview = { scores: [], recommendation: null, confidence: null, comments: null };

/** Settings. Nothing here returns or changes anything an applicant wrote. */
const DEVELOPER_MAY = [
  "get /admin/cycles",
  "post /admin/cycles",
  "post /admin/cycles/{cycleId}/transition",
  "get /admin/cycles/{cycleId}/openings",
  "post /admin/cycles/{cycleId}/openings",
  "post /admin/cycles/{cycleId}/openings/{openingId}/transition",
  "get /admin/teams",
  "post /admin/teams",
  "get /cycles/{cycleId}/forms",
  "post /cycles/{cycleId}/forms",
  "get /forms/{formId}/draft",
  "patch /forms/{formId}/draft",
  "post /forms/{formId}/questions",
  "post /forms/{formId}/reorder",
  "patch /questions/{questionId}",
  "delete /questions/{questionId}",
  "get /cycles/{cycleId}/teams/{teamId}/rubric",
  "post /cycles/{cycleId}/teams/{teamId}/rubric",
  "get /cycles/{cycleId}/teams/{teamId}/matching",
  "put /cycles/{cycleId}/teams/{teamId}/matching",
  // The test cycle, which holds made-up people. `sandbox.test.ts` covers these.
  "get /sandbox",
  "post /sandbox/reset",
  "delete /sandbox",
  "put /sandbox/date",
  "put /sandbox/view",
  "delete /sandbox/view",
];

/** Public, or about the caller alone, whoever they are. */
const NOT_A_STAFF_POWER = [
  "get /health",
  "get /auth/config",
  "get /cycles/current",
  "get /openings",
  "get /forms/{formId}/published",
  "get /invitations/{token}",
  "post /invitations/{token}/accept",
  "post /files",
];
const ownAccount = (route: string) => / \/me(\/|$)/.test(route);

/** Applicant data, and every road to it. Each is called with real ids and a valid body. */
const DEVELOPER_REFUSED: Record<string, () => unknown> = {
  ["get " + APPLICATIONS]: () => undefined,
  "get /applications/{applicationId}": () => undefined,
  "get /files/{fileId}/download": () => undefined,
  "post /files/{fileId}/commit": () => ({}),
  ["get " + RANKINGS]: () => undefined,
  ["patch " + RANKINGS]: () => ({ requiredReads: 1 }),
  ["post " + RANKINGS + "/snapshots"]: () => ({}),
  ["get " + DECISIONS]: () => undefined,
  ["patch " + DECISIONS + "/{applicationId}"]: () => ({
    outcome: "offered",
    expected: "pending",
  }),
  "get /cycles/{cycleId}/decisions": () => undefined,
  "post /cycles/{cycleId}/decisions/release": () => ({}),
  ["get " + REVIEWS]: () => undefined,
  ["get " + REVIEWS + "/{assignmentId}"]: () => undefined,
  ["patch " + REVIEWS + "/{assignmentId}/draft"]: () => emptyReview,
  ["post " + REVIEWS + "/{assignmentId}/submit"]: () => emptyReview,
  ["get " + REVIEWS + "/board/available"]: () => undefined,
  ["post " + REVIEWS + "/board/{applicationId}"]: () => ({}),
  ["post " + APPLICATIONS + "/{applicationId}/reviewers"]: () => ({
    reviewerId: "dev",
    criteria: [],
  }),
  "post /cycles/{cycleId}/teams/{teamId}/distribution": () => ({}),
  // Giving anybody access, including themselves.
  "post /grants": () => ({
    userId: "dev",
    role: "committee_director",
    teamId: ids.teamId,
    cycleId: ids.cycleId,
  }),
  "get /grants/directors/{cycleId}": () => undefined,
  "post /grants/directors/lookup": () => ({
    cycleId: ids.cycleId,
    teamId: ids.teamId,
    query: "dev",
  }),
  "get /grants/developers": () => undefined,
  "post /grants/developers": () => ({ andrewId: "dev", expiresAt: inDays(30) }),
  "delete /grants/developers/{grantId}": () => undefined,
  "delete /cycles/{cycleId}/grants/{id}": () => undefined,
  "post /teams/{teamId}/invitations": () => ({
    email: "dev@andrew.cmu.edu",
    cycleId: ids.cycleId,
    roles: ["committee_director"],
  }),
  "delete /cycles/{cycleId}/invitations/{id}": () => undefined,
  "post /admin/bootstrap/org-admin": () => ({ userId: "dev" }),
  // The leadership list and the office.
  "get /admin/leadership": () => undefined,
  "post /admin/leadership": () => ({
    entries: [{ section: "Tech", position: "Lead", name: "Dev", andrewId: "dev" }],
  }),
  "post /admin/leadership/remove": () => ({ section: "Tech", andrewId: "dev" }),
  "get /admin/scottylabs-director": () => undefined,
  "post /admin/scottylabs-director": () => ({ andrewId: "dev", previous: "" }),
  "get /admin/director-defaults": () => undefined,
  "post /admin/director-defaults": () => ({ teamId: ids.teamId, andrewId: "dev" }),
  "get /admin/governance": () => undefined,
  "get /admin/cycles/{cycleId}/teams/{teamId}/board-reviewers": () => undefined,
  // Acts that cannot be taken back.
  "post /forms/{formId}/publish": () => ({}),
  "get /admin/cycles/{cycleId}/deletion": () => undefined,
  "delete /admin/cycles/{cycleId}": () => undefined,
};

type Method = "get" | "post" | "put" | "patch" | "delete";
function call(route: string, headers: Headers, body?: unknown) {
  const [method, template] = route.split(" ") as [Method, string];
  const path = template.replaceAll(/\{(\w+)\}/g, (_, key: string) => {
    const value = ids[key as keyof typeof ids];
    if (!value) throw new Error(`No id for {${key}} in ${route}`);
    return value;
  });
  const pending = request(app)
    [method]("/v1" + path)
    .set(headers);
  return body === undefined ? pending : pending.send(body as object);
}

function allRoutes(): string[] {
  const spec = parse(readFileSync(new URL("../build/swagger.yaml", import.meta.url), "utf8")) as {
    paths: Record<string, Record<string, unknown>>;
  };
  return Object.entries(spec.paths).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => `${method} ${path}`),
  );
}

describe("a developer", () => {
  it("has a decision recorded for every route in the API", () => {
    const decided = new Set([
      ...DEVELOPER_MAY,
      ...NOT_A_STAFF_POWER,
      ...Object.keys(DEVELOPER_REFUSED),
    ]);
    const routes = allRoutes();
    expect(routes.filter((route) => !decided.has(route) && !ownAccount(route))).toEqual([]);
    expect([...decided].filter((route) => !routes.includes(route))).toEqual([]);
  });

  it("is refused every route that reaches applicants, access or the office", async () => {
    const dev = await seedDeveloper("dev");
    for (const [route, body] of Object.entries(DEVELOPER_REFUSED)) {
      const response = await call(route, dev.headers, body());
      expect(response.status, route).toBe(404);
      expect(JSON.stringify(response.body), route).not.toContain("privateperson");
    }
    const [untouched] = await testDb.select().from(application);
    expect(untouched!.status).toBe("under_review");
    expect(await testDb.select().from(recruitDirector)).toEqual([]);
    expect(await testDb.select().from(invitation)).toEqual([]);
  });

  it("changes settings on every committee", async () => {
    const dev = await seedDeveloper("dev");
    const cycle = await call("post /admin/cycles", dev.headers, {
      slug: "dev-cycle",
      name: "Dev cycle",
    });
    expect(cycle.status).toBe(201);
    const committee = await call("post /admin/teams", dev.headers, {
      slug: "outreach",
      name: "Outreach",
    });
    expect(committee.status).toBe(201);
    const openings = await call("get /admin/cycles/{cycleId}/openings", dev.headers).expect(200);
    expect(openings.body).toHaveLength(2);
    for (const row of openings.body)
      expect(row).toMatchObject({
        canManageRubric: true,
        canManageApplicants: false,
        canReadApplicants: false,
      });
    await call("get /forms/{formId}/draft", dev.headers).expect(200);
    await call("patch /forms/{formId}/draft", dev.headers, { title: "Renamed" }).expect(200);
    const matching = "/cycles/{cycleId}/teams/{teamId}/matching";
    await call("get " + matching, dev.headers).expect(200);
  });

  it("sees setup and the end date, and nothing it can appoint with", async () => {
    const dev = await seedDeveloper("dev");
    const me = await call("get /me", dev.headers).expect(200);
    expect(me.body).toMatchObject({ adminSetup: true, staff: true, canAssignDirectors: false });
    expect(new Date(me.body.developerUntil).getTime()).toBeGreaterThan(Date.now());
    expect(me.body).not.toHaveProperty("scottyLabsDirector");
    expect(me.body).not.toHaveProperty("canAppointDirector");
  });

  it("stops the moment the access ends or is taken away", async () => {
    const ended = await seedDeveloper("ended", {
      createdAt: new Date(Date.now() - 10 * DAY),
      expiresAt: past,
    });
    const removed = await seedDeveloper("removed", { revokedAt: now });
    for (const person of [ended, removed]) {
      await call("get /admin/teams", person.headers).expect(404);
      const me = await call("get /me", person.headers).expect(200);
      expect(me.body).toMatchObject({ staff: false, adminSetup: false });
      expect(me.body).not.toHaveProperty("developerUntil");
    }
  });
});

describe("giving and removing developer access", () => {
  const developers = "/v1/grants/developers";

  it("belongs to the Director of ScottyLabs alone, and is recorded", async () => {
    const director = await seedDirector("director");
    const target = await seedApplicant("newdev");
    const body = { andrewId: "newdev", expiresAt: inDays(150) };
    const keycloakAdmin = await seedApplicant("kcadmin");
    const labDirector = await seedStaff("labdirector", {
      role: "committee_director",
      teamId: ids.teamId,
      cycleId: ids.cycleId,
    });
    const others: Headers[] = [
      owner,
      labDirector.headers,
      target.headers,
      authHeader({ sub: `${keycloakAdmin.andrewId}-sub`, groups: [process.env["ADMIN_GROUP"]!] }),
    ];
    for (const headers of others)
      await request(app).post(developers).set(headers).send(body).expect(404);

    const made = await request(app)
      .post(developers)
      .set(director.headers)
      .send({ ...body, andrewId: " NewDev " })
      .expect(201);
    const listed = await request(app).get(developers).set(director.headers).expect(200);
    expect(listed.body).toEqual([
      {
        grantId: made.body.grantId,
        andrewId: "newdev",
        name: "newdev",
        expiresAt: body.expiresAt,
        grantedBy: "director",
      },
    ]);
    await call("get /admin/teams", target.headers).expect(200);

    const url = `${developers}/${made.body.grantId}`;
    for (const headers of others) await request(app).delete(url).set(headers).expect(404);
    await request(app).delete(url).set(director.headers).expect(204);
    await call("get /admin/teams", target.headers).expect(404);

    const events = await testDb
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.subjectId, made.body.grantId));
    expect(events.map((event) => event.action).sort()).toEqual(["grant.created", "grant.revoked"]);
    for (const event of events) {
      expect(event.actorUserId).toBe("director");
      expect(event.metadataJson).toMatchObject({
        role: "developer",
        userId: "newdev",
        expiresAt: body.expiresAt,
      });
    }
  });

  it("explains a person who has not signed in, and an end date that is too far or past", async () => {
    const director = await seedDirector("director");
    await seedApplicant("newdev");
    const send = (andrewId: string, expiresAt: string) =>
      request(app).post(developers).set(director.headers).send({ andrewId, expiresAt }).expect(422);
    expect((await send("stranger", inDays(30))).body.message).toContain("sign in once");
    for (const end of [inDays(-1), inDays(184), "not a date"])
      expect((await send("newdev", end)).body.message).toContain("end date");
    expect((await send("newdev@andrew.cmu.edu", inDays(30))).body.message).toContain("Andrew ID");
  });

  it("renews by replacing, whether the old one is live or has ended", async () => {
    const director = await seedDirector("director");
    await seedDeveloper("dev");
    await seedDeveloper("lapsed", { createdAt: new Date(Date.now() - 10 * DAY), expiresAt: past });
    for (const andrewId of ["dev", "lapsed"]) {
      await request(app)
        .post(developers)
        .set(director.headers)
        .send({ andrewId, expiresAt: inDays(60) })
        .expect(201);
      const held = await testDb
        .select()
        .from(permissionGrant)
        .where(eq(permissionGrant.userId, andrewId));
      expect(held).toHaveLength(2);
      expect(held.filter((row) => row.revokedAt === null)).toHaveLength(1);
    }
  });

  it("lets a developer give up their own access and nobody else's", async () => {
    const dev = await seedDeveloper("dev");
    const other = await seedDeveloper("otherdev");
    await call("delete /me/developer-access", dev.headers).expect(204);
    await call("get /admin/teams", dev.headers).expect(404);
    await call("get /admin/teams", other.headers).expect(200);
    await call("delete /me/developer-access", dev.headers).expect(404);
  });
});

describe("the Director of ScottyLabs", () => {
  const reading = [
    "get " + APPLICATIONS,
    "get /applications/{applicationId}",
    "get " + RANKINGS,
    "get " + DECISIONS,
  ];

  it("reads every committee's applicants, reviews and decisions", async () => {
    const director = await seedDirector("director");
    const [applicants, detail, rankings, decisions] = await Promise.all(
      reading.map((route) => call(route, director.headers).expect(200)),
    );
    expect(applicants!.body).toMatchObject([
      { applicantName: "privateperson", assignedReviewerNames: [reviewerId], completedReviews: 1 },
    ]);
    expect(detail!.body).toMatchObject({
      applicantName: "privateperson",
      reviewerAssignments: [{ reviewerName: reviewerId }],
    });
    expect(rankings!.body).toMatchObject({ editable: false, rows: [{ name: "privateperson" }] });
    expect(decisions!.body).toMatchObject({
      editable: true,
      canDecide: false,
      rows: [{ name: "privateperson", outcome: "pending" }],
    });
    const openings = await call("get /admin/cycles/{cycleId}/openings", director.headers);
    expect(openings.body).toMatchObject([
      { canReadApplicants: true, canManageApplicants: false },
      { canReadApplicants: true, canManageApplicants: false },
    ]);
  });

  it("does not change what a committee decided or a reviewer wrote", async () => {
    const director = await seedDirector("director");
    const changes = [
      "patch " + DECISIONS + "/{applicationId}",
      "patch " + RANKINGS,
      "post " + RANKINGS + "/snapshots",
      "patch " + REVIEWS + "/{assignmentId}/draft",
      "post " + REVIEWS + "/{assignmentId}/submit",
      "post " + APPLICATIONS + "/{applicationId}/reviewers",
      "post /cycles/{cycleId}/teams/{teamId}/distribution",
    ];
    for (const route of changes) {
      const response = await call(route, director.headers, DEVELOPER_REFUSED[route]!());
      expect(response.status, route).toBe(404);
    }
  });

  it("reads because of the office, so an organization admin still reads nothing", async () => {
    for (const route of reading) {
      const response = await call(route, owner);
      expect(response.status, route).toBe(404);
    }
    const director = await seedDirector("director");
    await testDb.delete(recruitDirector);
    for (const route of reading) {
      const response = await call(route, director.headers);
      expect(response.status, route).toBe(404);
    }
  });

  it("can have an invitation accepted, which their own access has to back", async () => {
    const director = await seedDirector("director");
    const invited = await seedApplicant("newlead");
    const sent = await call("post /teams/{teamId}/invitations", director.headers, {
      email: "newlead@andrew.cmu.edu",
      cycleId: ids.cycleId,
      roles: ["committee_director"],
    }).expect(201);
    await request(app)
      .post(`/v1/invitations/${sent.body.token}/accept`)
      .set(invited.headers)
      .expect(200);
    await call("get " + APPLICATIONS, invited.headers).expect(200);
  });
});

describe("who fills the office", () => {
  const office = "/v1/admin/scottylabs-director";
  const list = "/v1/admin/leadership";
  const exec = {
    section: "Exec",
    position: "Director of ScottyLabs",
    name: "Next Director",
    andrewId: "nextdirector",
  };

  it("keeps an organization admin out of the Exec section, and lets them edit the rest", async () => {
    await seedDirector("director");
    const tech = { ...exec, section: "Tech", position: "Lead" };
    await request(app)
      .post(list)
      .set(owner)
      .send({ entries: [tech] })
      .expect(200);
    await request(app)
      .post(list)
      .set(owner)
      .send({ entries: [tech, exec] })
      .expect(404);
    await request(app)
      .post(list)
      .set(owner)
      .send({ entries: [{ ...exec, section: " Exec " }] })
      .expect(404);
    await request(app)
      .post(list + "/remove")
      .set(owner)
      .send({ section: "Exec", andrewId: "director" })
      .expect(404);
    await request(app)
      .post(office)
      .set(owner)
      .send({ andrewId: "", previous: "director" })
      .expect(404);
    const execNow = await testDb.select().from(leadership).where(eq(leadership.section, "Exec"));
    expect(execNow.map((row) => row.andrewId)).toEqual(["director"]);
  });

  it("lets the Director hand over to somebody else", async () => {
    const director = await seedDirector("director");
    const next = await seedApplicant("nextdirector");
    await request(app)
      .post(list)
      .set(director.headers)
      .send({ entries: [exec] })
      .expect(200);
    await request(app)
      .post(office)
      .set(director.headers)
      .send({ andrewId: "nextdirector", previous: "director" })
      .expect(200);
    await call("get " + APPLICATIONS, next.headers).expect(200);
    await call("get " + APPLICATIONS, director.headers).expect(404);
  });

  it("lets the Keycloak admin group fill it only while it is empty", async () => {
    const person = await seedApplicant("kcadmin");
    const headers = authHeader({
      sub: `${person.andrewId}-sub`,
      groups: [process.env["ADMIN_GROUP"]!],
    });
    expect((await call("get /me", headers)).body.canAppointDirector).toBe(true);
    await request(app)
      .post(list)
      .set(headers)
      .send({ entries: [exec] })
      .expect(200);
    const body = { andrewId: "nextdirector", previous: "" };
    await request(app).post(office).set(headers).send(body).expect(200);
    await request(app)
      .post(office)
      .set(headers)
      .send({ andrewId: "", previous: "nextdirector" })
      .expect(404);
    expect((await call("get /me", headers)).body).not.toHaveProperty("canAppointDirector");
  });
});

describe("emergency access to one committee", () => {
  const grant = (headers: Headers, expiresInHours: number) =>
    request(app).post("/v1/grants").set(headers).send({
      userId: "dev",
      role: "committee_director",
      teamId: ids.teamId,
      cycleId: ids.cycleId,
      expiresInHours,
    });

  it("lasts at most three days, reaches one committee, and is recorded", async () => {
    const director = await seedDirector("director");
    const dev = await seedDeveloper("dev");
    for (const hours of [0, 73, 1.5]) await grant(director.headers, hours).expect(422);
    const made = await grant(director.headers, 48).expect(201);
    await call("get /applications/{applicationId}", dev.headers).expect(200);
    const elsewhere = await request(app)
      .get(`/v1/cycles/${ids.cycleId}/teams/${ids.otherTeamId}/rankings`)
      .set(dev.headers);
    expect(elsewhere.status).toBe(404);
    const [event] = await testDb
      .select()
      .from(auditEvent)
      .where(
        and(eq(auditEvent.subjectId, made.body.grantId), eq(auditEvent.action, "grant.created")),
      );
    const ends = (event!.metadataJson as { expiresAt: string }).expiresAt;
    expect(new Date(ends).getTime() - Date.now()).toBeLessThanOrEqual(48 * 60 * 60 * 1000);

    await grant(director.headers, 24).expect(409);
    await testDb
      .update(permissionGrant)
      .set({ expiresAt: past })
      .where(eq(permissionGrant.id, made.body.grantId));
    await call("get /applications/{applicationId}", dev.headers).expect(404);
    await grant(director.headers, 24).expect(201);
    await call("get /applications/{applicationId}", dev.headers).expect(200);
  });
});
