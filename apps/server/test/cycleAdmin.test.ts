import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { authHeader, seedApplicant, seedStaff } from "./fixtures.ts";
import { resetDb } from "./harness.ts";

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
    await request(app).post(`/v1/admin/cycles/${cycle.body.id}/openings`).set(adminHeaders).send({ teamId: design.body.id });
    await request(app).post(`/v1/admin/cycles/${cycle.body.id}/openings`).set(adminHeaders).send({ teamId: labrador.body.id });
    await request(app).post(`/v1/admin/cycles/${otherCycle.body.id}/openings`).set(adminHeaders).send({ teamId: design.body.id });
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

    const wrongCycle = await request(app)
      .get(`/v1/admin/cycles/${otherCycle.body.id}/openings`)
      .set(director.headers);
    expect(wrongCycle.status).toBe(200);
    expect(wrongCycle.body).toEqual([]);
  });
});
