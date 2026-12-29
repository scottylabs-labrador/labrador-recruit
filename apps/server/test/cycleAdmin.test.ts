import {
  auditEvent,
  form,
  formVersion,
  recruitmentCycle,
  rubric,
  rubricCriterion,
} from "@recruit/db/schema";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { parseGovernance } from "../src/services/cycleAdminService.ts";
import { authHeader, seedApplicant, seedStaff } from "./fixtures.ts";
import { resetDb, testDb } from "./harness.ts";

let adminHeaders: Record<string, string>;

beforeEach(async () => {
  await resetDb();
  const admin = await seedApplicant("cycle-admin");
  adminHeaders = authHeader({
    sub: `${admin.andrewId}-sub`,
    groups: [process.env["ADMIN_GROUP"]!],
  });
});

describe("cycle and opening setup", () => {
  it("validates governance suggestions and keeps the confirmed leadership changes", async () => {
    await request(app).get("/v1/admin/governance").set(adminHeaders).expect(404);
    const source = `director: tkanz
committees:
  design: { name: Design, director: jeanchen }
  labrador: { name: Labrador, director: hbenko }`;
    expect(parseGovernance(source)).toEqual({
      director: "hbenko",
      committees: [
        { slug: "design", name: "Design", andrewId: "jeanchen" },
        { slug: "labrador", name: "Labrador", andrewId: "yh4" },
      ],
    });
    expect(() => parseGovernance(source.replace("jeanchen", "not an id"))).toThrow();
    expect(() => parseGovernance("<html>Login</html>")).toThrow();
  });

  it("accepts a cycle limit and rejects fractions", async () => {
    const body = { slug: "spring-2027", name: "Spring 2027" };
    await request(app)
      .post("/v1/admin/cycles")
      .set(adminHeaders)
      .send({ ...body, maxCommitteesPerApplicant: 1.5 })
      .expect(422);
    const created = await request(app)
      .post("/v1/admin/cycles")
      .set(adminHeaders)
      .send({ ...body, maxCommitteesPerApplicant: 2 })
      .expect(201);
    expect(created.body.maxCommitteesPerApplicant).toBe(2);
  });

  it("separates a directory title from a live Director of ScottyLabs appointment", async () => {
    const org = await seedStaff("appointadmin", { role: "org_admin" });
    const url = "/v1/admin/scottylabs-director";
    const body = { andrewId: "newdirector", previous: "" };
    await request(app)
      .post("/v1/admin/leadership")
      .set(adminHeaders)
      .send({
        entries: [
          {
            name: "New Director",
            section: "Exec",
            position: "Director of ScottyLabs",
            andrewId: "newdirector",
          },
        ],
      })
      .expect(200);
    // The office reads every applicant, so an organization admin may not fill it.
    await request(app).post(url).set(org.headers).send(body).expect(404);
    await request(app).post(url).set(adminHeaders).send(body).expect(200);
    const appointed = await seedApplicant("newdirector");
    const me = await request(app).get("/v1/me").set(appointed.headers).expect(200);
    expect(me.body.canAssignDirectors).toBe(true);
    await request(app).get("/v1/admin/leadership").set(appointed.headers).expect(200);
    await request(app)
      .post(url)
      .set(appointed.headers)
      .send({ andrewId: "", previous: "newdirector" })
      .expect(200);
    await request(app).get("/v1/admin/leadership").set(appointed.headers).expect(404);
  });

  it("keeps editable director preferences private and independent of grants", async () => {
    const org = await seedStaff("defaultadmin", { role: "org_admin" });
    const team = await request(app)
      .post("/v1/admin/teams")
      .set(adminHeaders)
      .send({ name: "Events", slug: "events" })
      .expect(201);
    const url = "/v1/admin/director-defaults";
    const body = { teamId: team.body.id, andrewId: "samplelead" };
    await request(app).post(url).set(org.headers).send(body).expect(200);
    await request(app).get(url).set(org.headers).expect(200, [body]);
    await request(app).get(url).set(adminHeaders).expect(404);
    await request(app).post(url).set(adminHeaders).send(body).expect(404);
    await request(app)
      .post(url)
      .set(org.headers)
      .send({ ...body, andrewId: "" })
      .expect(200);
    await request(app).get(url).set(org.headers).expect(200, []);
  });
  it("lets the bootstrap admin create a cycle, add teams, create openings, and list them", async () => {
    const cycleResponse = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "fall-2027",
      name: "Fall 2027",
      timeZone: "America/New_York",
      opensAt: "2027-08-20T04:00:00.000Z",
      closesAt: "2027-09-10T04:00:00.000Z",
    });

    expect(cycleResponse.status).toBe(201);
    expect(cycleResponse.body.status).toBe("draft");
    expect(cycleResponse.body.maxCommitteesPerApplicant).toBeNull();

    const teamResponse = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "design",
      name: "Design",
    });
    expect(teamResponse.status).toBe(201);

    const openingResponse = await request(app)
      .post(`/v1/admin/cycles/${cycleResponse.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: teamResponse.body.id });
    expect(openingResponse.status).toBe(201);
    expect(openingResponse.body.status).toBe("draft");

    const cycles = await request(app).get("/v1/admin/cycles").set(adminHeaders);
    expect(cycles.status).toBe(200);
    expect(cycles.body.map((cycle: { id: string }) => cycle.id)).toContain(cycleResponse.body.id);

    const openings = await request(app)
      .get(`/v1/admin/cycles/${cycleResponse.body.id}/openings`)
      .set(adminHeaders);
    expect(openings.status).toBe(200);
    expect(openings.body[0]?.teamName).toBe("Design");
  });

  it("does not let a student create or list internal cycle setup", async () => {
    const student = await seedApplicant("applicant");

    const create = await request(app).post("/v1/admin/cycles").set(student.headers).send({
      slug: "fall-2027",
      name: "Fall 2027",
    });
    expect(create.status).toBe(404);

    const list = await request(app).get("/v1/admin/cycles").set(student.headers);
    expect(list.status).toBe(404);
  });

  it("rejects invalid time zones and reversed application windows", async () => {
    const invalidZone = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "fall-2027",
      name: "Fall 2027",
      timeZone: "Mars/Olympus",
    });
    expect(invalidZone.status).toBe(422);

    const reversedWindow = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "fall-2027",
      name: "Fall 2027",
      opensAt: "2027-09-10T04:00:00.000Z",
      closesAt: "2027-08-20T04:00:00.000Z",
    });
    expect(reversedWindow.status).toBe(422);
  });

  it("does not let a committee director create cycle-wide openings", async () => {
    const cycle = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "fall-2027",
      name: "Fall 2027",
    });
    const team = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "design",
      name: "Design",
    });
    const director = await seedStaff("director", {
      role: "committee_director",
      teamId: team.body.id,
      cycleId: cycle.body.id,
    });

    const response = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(director.headers)
      .send({ teamId: team.body.id });

    expect(response.status).toBe(404);
  });

  it("shows directors only openings in their team and active cycle", async () => {
    const cycle = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "fall-2027",
      name: "Fall 2027",
    });
    const otherCycle = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "spring-2028",
      name: "Spring 2028",
    });
    const design = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "design",
      name: "Design",
    });
    const labrador = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "labrador",
      name: "Labrador",
    });
    await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: design.body.id });
    await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: labrador.body.id });
    await request(app)
      .post(`/v1/admin/cycles/${otherCycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: design.body.id });
    const director = await seedStaff("design-director", {
      role: "committee_director",
      teamId: design.body.id,
      cycleId: cycle.body.id,
    });

    const visible = await request(app)
      .get(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(director.headers);
    expect(visible.status).toBe(200);
    expect(visible.body.map((row: { teamName: string }) => row.teamName)).toEqual(["Design"]);
    expect(visible.body[0]?.canCreateForm).toBe(true);
    expect(visible.body[0]?.canManageApplicants).toBe(true);

    const editor = await seedStaff("design-question-editor", {
      role: "question_editor",
      teamId: design.body.id,
      cycleId: cycle.body.id,
    });
    const editorOpenings = await request(app)
      .get(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(editor.headers);
    expect(editorOpenings.status).toBe(200);
    expect(editorOpenings.body[0]?.canManageApplicants).toBe(false);

    const org = await seedStaff("rubric-admin", { role: "org_admin" });
    const boardPerson = await seedApplicant("testboard");
    const boardEntry = {
      section: "Senior Advisory Board",
      name: "Sample Advisor",
      position: "Member",
      andrewId: "testboard",
    };
    const directory = "/v1/admin/leadership";
    const payload = {
      entries: [boardEntry, { ...boardEntry, section: "Tech", andrewId: "example" }],
    };
    await request(app).post(directory).set(director.headers).send(payload).expect(404);
    await request(app).post(directory).set(org.headers).send(payload).expect(200, { count: 2 });
    await request(app).get(directory).set(boardPerson.headers).expect(404);
    const boardUrl =
      "/v1/admin/cycles/" + cycle.body.id + "/teams/" + design.body.id + "/board-reviewers";
    await request(app)
      .get(boardUrl)
      .set(director.headers)
      .expect(200, [{ name: "Sample Advisor", andrewId: "testboard" }]);
    await request(app).get(boardUrl).set(boardPerson.headers).expect(404);
    const surfaces = await request(app).get("/v1/me").set(boardPerson.headers).expect(200);
    expect(surfaces.body).toMatchObject({
      boardReviewer: true,
      staff: false,
      adminSetup: false,
      staffCycles: [],
    });
    const removal = { section: boardEntry.section, andrewId: boardEntry.andrewId };
    await request(app)
      .post(directory + "/remove")
      .set(director.headers)
      .send(removal)
      .expect(404);
    await request(app)
      .post(directory + "/remove")
      .set(org.headers)
      .send(removal)
      .expect(200);
    await request(app).get(boardUrl).set(director.headers).expect(200, []);
    const reviewer = await seedStaff("rubric-reviewer", {
      role: "reviewer",
      teamId: design.body.id,
      cycleId: cycle.body.id,
    });
    const url = (id: string, teamId: string) => "/v1/cycles/" + id + "/teams/" + teamId + "/rubric";
    const designUrl = url(cycle.body.id, design.body.id);
    const labUrl = url(cycle.body.id, labrador.body.id);
    const draft = {
      version: 0,
      criteria: [{ name: "Craft", weight: 2, description: "Attention to detail" }],
    };
    await request(app).post(designUrl).set(director.headers).send(draft).expect(200);
    await request(app).post(labUrl).set(director.headers).send(draft).expect(404);
    await request(app)
      .post(url(otherCycle.body.id, design.body.id))
      .set(director.headers)
      .send(draft)
      .expect(404);
    for (const headers of [reviewer.headers, editor.headers, adminHeaders]) {
      await request(app).post(designUrl).set(headers).send(draft).expect(404);
    }
    await request(app).post(designUrl).set(org.headers).send(draft).expect(409);
    await request(app)
      .post(designUrl)
      .set(org.headers)
      .send({ ...draft, version: 1, criteria: [] })
      .expect(422);
    await request(app)
      .post(designUrl)
      .set(org.headers)
      .send({ ...draft, version: 1 })
      .expect(200);
    await request(app)
      .post(labUrl)
      .set(org.headers)
      .send({ version: 0, criteria: [{ name: "Reliability", weight: 1, description: "" }] })
      .expect(200);
    const updated = await request(app).get(designUrl).set(director.headers).expect(200);
    expect(updated.body).toEqual({ ...draft, version: 2 });
    const wrongCycle = await request(app)
      .get(`/v1/admin/cycles/${otherCycle.body.id}/openings`)
      .set(director.headers);
    expect(wrongCycle.status).toBe(404);
  });

  it("requires an explicit legal cycle step and audits the actor and status change", async () => {
    const cycle = await request(app)
      .post("/v1/admin/cycles")
      .set(adminHeaders)
      .send({
        slug: "fall-2027",
        name: "Fall 2027",
        opensAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        closesAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      });
    const skipped = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "open" });
    expect(skipped.status).toBe(409);

    const teamResponse = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "design",
      name: "Design",
    });
    const opening = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: teamResponse.body.id });
    const [formRow] = await testDb
      .insert(form)
      .values({
        cycleId: cycle.body.id,
        teamId: teamResponse.body.id,
        openingId: opening.body.id,
        kind: "committee",
        title: "Design application",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning({ id: form.id });
    await testDb.insert(formVersion).values({
      formId: formRow!.id,
      version: 1,
      status: "published",
      publishedAt: new Date(),
      createdBy: "cycle-admin",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "scheduled" })
      .expect(422);
    const [publishedRubric] = await testDb
      .insert(rubric)
      .values({
        openingId: opening.body.id,
        teamId: teamResponse.body.id,
        version: 1,
        status: "active",
        createdBy: "cycle-admin",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning({ id: rubric.id });
    await testDb.insert(rubricCriterion).values({
      rubricId: publishedRubric!.id,
      name: "Design",
      position: 1,
      minimumScore: 1,
      maximumScore: 5,
    });
    const scheduled = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "scheduled" });
    expect(scheduled.status).toBe(200);
    expect(scheduled.body.status).toBe("scheduled");

    const events = await testDb.select().from(auditEvent);
    expect(events).toHaveLength(1);
    expect(events[0]?.actorUserId).toBe("cycle-admin");
    expect(events[0]?.action).toBe("cycle.status.changed");
    expect(events[0]?.metadataJson).toEqual({ oldStatus: "draft", newStatus: "scheduled" });
  });

  it("hides cycle transitions from callers without a grant", async () => {
    const cycle = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "fall-2027",
      name: "Fall 2027",
    });
    const student = await seedApplicant("applicant");
    const response = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(student.headers)
      .send({ status: "scheduled" });
    expect(response.status).toBe(404);
  });

  it("does not allow a draft opening to be closed directly", async () => {
    const cycle = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "fall-2027",
      name: "Fall 2027",
    });
    const teamResponse = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "design",
      name: "Design",
    });
    const opening = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: teamResponse.body.id });

    const response = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings/${opening.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "closed" });

    expect(response.status).toBe(409);
    expect(await testDb.select().from(auditEvent)).toHaveLength(0);
  });

  it("keeps an archived cycle read-only", async () => {
    const cycle = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "fall-2027",
      name: "Fall 2027",
    });
    const teamResponse = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "design",
      name: "Design",
    });
    const opening = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: teamResponse.body.id });
    await testDb.update(recruitmentCycle).set({ status: "archived" });
    const response = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "draft" });
    expect(response.status).toBe(422);

    const openingResponse = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings/${opening.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "open" });
    expect(openingResponse.status).toBe(422);

    const createOpeningResponse = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: teamResponse.body.id });
    expect(createOpeningResponse.status).toBe(422);
    expect(await testDb.select().from(auditEvent)).toHaveLength(0);
  });

  it("opens a team only after its cycle is scheduled and its form is published", async () => {
    const cycle = await request(app)
      .post("/v1/admin/cycles")
      .set(adminHeaders)
      .send({
        slug: "fall-2027",
        name: "Fall 2027",
        opensAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        closesAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      });
    const teamResponse = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "design",
      name: "Design",
    });
    const opening = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: teamResponse.body.id });
    const [formRow] = await testDb
      .insert(form)
      .values({
        cycleId: cycle.body.id,
        teamId: teamResponse.body.id,
        openingId: opening.body.id,
        kind: "committee",
        title: "Design application",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning({ id: form.id });
    await testDb.insert(formVersion).values({
      formId: formRow!.id,
      version: 1,
      status: "published",
      publishedAt: new Date(),
      createdBy: "cycle-admin",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "scheduled" })
      .expect(422);
    const [publishedRubric] = await testDb
      .insert(rubric)
      .values({
        openingId: opening.body.id,
        teamId: teamResponse.body.id,
        version: 1,
        status: "active",
        createdBy: "cycle-admin",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning({ id: rubric.id });
    await testDb.insert(rubricCriterion).values({
      rubricId: publishedRubric!.id,
      name: "Design",
      position: 1,
      minimumScore: 1,
      maximumScore: 5,
    });
    const scheduled = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "scheduled" });
    expect(scheduled.status).toBe(200);

    const cycleTooEarly = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "open" });
    expect(cycleTooEarly.status).toBe(422);

    const tooEarly = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings/${opening.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "open" });
    expect(tooEarly.status).toBe(422);

    await testDb.update(recruitmentCycle).set({ opensAt: new Date(Date.now() - 60_000) });
    const opened = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings/${opening.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "open" });
    expect(opened.status).toBe(200);
    expect(opened.body.status).toBe("open");

    const cycleOpened = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "open" });
    expect(cycleOpened.status).toBe(200);
    expect(cycleOpened.body.status).toBe("open");

    const publicCycle = await request(app).get("/v1/cycles/current");
    const publicOpenings = await request(app).get("/v1/openings");
    expect(publicCycle.status).toBe(200);
    expect(publicOpenings.body).toHaveLength(1);
    expect(publicOpenings.body[0]?.accepting).toBe(true);

    const wrongCycle = await request(app).post("/v1/admin/cycles").set(adminHeaders).send({
      slug: "spring-2028",
      name: "Spring 2028",
    });
    const wrongCycleAttempt = await request(app)
      .post(`/v1/admin/cycles/${wrongCycle.body.id}/openings/${opening.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "closed" });
    expect(wrongCycleAttempt.status).toBe(404);

    const applicant = await seedApplicant("applicant");
    const noGrantAttempt = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings/${opening.body.id}/transition`)
      .set(applicant.headers)
      .send({ status: "closed" });
    expect(noGrantAttempt.status).toBe(404);

    const statusEvents = await testDb.select().from(auditEvent);
    expect(statusEvents).toHaveLength(3);
    expect(statusEvents.map((event) => event.action).sort()).toEqual([
      "cycle.status.changed",
      "cycle.status.changed",
      "recruitment_opening.status.changed",
    ]);
  });

  it("refuses to open an opening whose form is not published", async () => {
    const cycle = await request(app)
      .post("/v1/admin/cycles")
      .set(adminHeaders)
      .send({
        slug: "fall-2027",
        name: "Fall 2027",
        opensAt: new Date(Date.now() - 60_000).toISOString(),
      });
    const teamResponse = await request(app).post("/v1/admin/teams").set(adminHeaders).send({
      slug: "design",
      name: "Design",
    });
    const opening = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
      .set(adminHeaders)
      .send({ teamId: teamResponse.body.id });
    await testDb.update(recruitmentCycle).set({ status: "scheduled" });

    const response = await request(app)
      .post(`/v1/admin/cycles/${cycle.body.id}/openings/${opening.body.id}/transition`)
      .set(adminHeaders)
      .send({ status: "open" });
    expect(response.status).toBe(422);
    expect(await testDb.select().from(auditEvent)).toHaveLength(0);
  });

  describe("a cycle whose opening date has passed (ADR 0011)", () => {
    const hour = 60 * 60 * 1000;

    /** A cycle with one committee whose form and rubric are published. */
    async function readyCycle(opensAt: Date | null, closesAt: Date | null) {
      const cycle = await request(app)
        .post("/v1/admin/cycles")
        .set(adminHeaders)
        .send({
          slug: "fall-2026",
          name: "Fall 2026",
          opensAt: opensAt?.toISOString() ?? null,
          closesAt: closesAt?.toISOString() ?? null,
        })
        .expect(201);
      const created = await request(app)
        .post("/v1/admin/teams")
        .set(adminHeaders)
        .send({ slug: "design", name: "Design" })
        .expect(201);
      const opening = await request(app)
        .post(`/v1/admin/cycles/${cycle.body.id}/openings`)
        .set(adminHeaders)
        .send({ teamId: created.body.id })
        .expect(201);
      const now = new Date();
      const [formRow] = await testDb
        .insert(form)
        .values({
          cycleId: cycle.body.id,
          teamId: created.body.id,
          openingId: opening.body.id,
          kind: "committee",
          title: "Design application",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: form.id });
      await testDb.insert(formVersion).values({
        formId: formRow!.id,
        version: 1,
        status: "published",
        publishedAt: now,
        createdBy: "cycle-admin",
        createdAt: now,
        updatedAt: now,
      });
      const [rubricRow] = await testDb
        .insert(rubric)
        .values({
          openingId: opening.body.id,
          teamId: created.body.id,
          version: 1,
          status: "active",
          createdBy: "cycle-admin",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: rubric.id });
      await testDb.insert(rubricCriterion).values({
        rubricId: rubricRow!.id,
        name: "Craft",
        position: 1,
        minimumScore: 1,
        maximumScore: 5,
      });
      const base = `/v1/admin/cycles/${cycle.body.id}`;
      return {
        move: (status: string) =>
          request(app).post(`${base}/transition`).set(adminHeaders).send({ status }),
        openCommittee: () =>
          request(app)
            .post(`${base}/openings/${opening.body.id}/transition`)
            .set(adminHeaders)
            .send({ status: "open" }),
      };
    }

    it("schedules and opens, but shows applicants nothing until somebody opens it", async () => {
      const cycle = await readyCycle(
        new Date(Date.now() - 48 * hour),
        new Date(Date.now() + 48 * hour),
      );

      await cycle.move("scheduled").expect(200);
      await request(app).get("/v1/cycles/current").expect(404);
      await cycle.openCommittee().expect(200);
      await request(app).get("/v1/cycles/current").expect(404);
      await cycle.move("open").expect(200);

      const current = await request(app).get("/v1/cycles/current").expect(200);
      expect(current.body.name).toBe("Fall 2026");
    });

    it("refuses to schedule once the closing date has passed too", async () => {
      const cycle = await readyCycle(
        new Date(Date.now() - 48 * hour),
        new Date(Date.now() - 24 * hour),
      );

      const refused = await cycle.move("scheduled").expect(422);
      expect(refused.body.message).toContain("closing date has already passed");
      expect(await testDb.select().from(auditEvent)).toHaveLength(0);
    });

    it("still needs an opening date", async () => {
      const cycle = await readyCycle(null, new Date(Date.now() + 48 * hour));

      const refused = await cycle.move("scheduled").expect(422);
      expect(refused.body.message).toContain("Set an application opening date");
    });
  });

  it("names the cycle or committee already in the way, in plain words", async () => {
    const send = (path: string, body: object) =>
      request(app).post(path).set(adminHeaders).send(body);
    await send("/v1/admin/cycles", { slug: "spring-2027", name: "Spring 2027" }).expect(201);
    await send("/v1/admin/teams", { slug: "design", name: "Design" }).expect(201);

    const cycle = await send("/v1/admin/cycles", { slug: "spring-2027", name: "Again" });
    expect(cycle.status).toBe(409);
    expect(cycle.body.message).toBe(
      "Spring 2027 already exists. Give this cycle a different name.",
    );
    const committee = await send("/v1/admin/teams", { slug: "design", name: "Again" });
    expect(committee.status).toBe(409);
    expect(committee.body.message).toBe(
      "The Design committee already uses that short name. Choose a different one.",
    );
    await send("/v1/admin/cycles", {
      slug: "spring-2027-round-2",
      name: "Spring 2027 (round 2)",
    }).expect(201);
  });
});
