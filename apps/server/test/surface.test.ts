import { permissionGrant, recruitmentCycle, team } from "@recruit/db/schema";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { authHeader, seedApplicant } from "./fixtures.ts";
import { testDb } from "./harness.ts";

async function createCycle(slug: string, name: string, createdBy: string): Promise<string> {
  const now = new Date();
  const [cycle] = await testDb
    .insert(recruitmentCycle)
    .values({ slug, name, createdBy, createdAt: now, updatedAt: now })
    .returning({ id: recruitmentCycle.id });
  return cycle!.id;
}

describe("GET /v1/me", () => {
  it("shows only applicant access to a CMU account without live staff grants", async () => {
    const applicant = await seedApplicant("surface-applicant");

    const response = await request(app).get("/v1/me").set(applicant.headers);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      applicant: true,
      staff: false,
      canAssignDirectors: false,
      adminSetup: false,
      staffCycles: [],
    });
    expect(response.body).not.toHaveProperty("role");
    expect(response.body).not.toHaveProperty("grants");
  });

  it("says when somebody only reviews, until they hold any other role", async () => {
    const person = await seedApplicant("surface-reviewer");
    const cycleId = await createCycle("surface-review", "Spring 2028", person.andrewId);
    const now = new Date();
    const [reviewed] = await testDb
      .insert(team)
      .values({ slug: "surface-team", name: "Surface team", createdAt: now, updatedAt: now })
      .returning({ id: team.id });
    const grant = (role: "reviewer" | "question_editor") =>
      testDb.insert(permissionGrant).values({
        userId: person.andrewId,
        role,
        scope: "team",
        teamId: reviewed!.id,
        cycleId,
        grantedBy: person.andrewId,
        createdAt: now,
      });

    await grant("reviewer");
    const before = await request(app).get("/v1/me").set(person.headers);
    expect(before.body).toMatchObject({ staff: true, reviewerOnly: true });

    await grant("question_editor");
    const after = await request(app).get("/v1/me").set(person.headers);
    expect(after.body.staff).toBe(true);
    expect(after.body).not.toHaveProperty("reviewerOnly");
  });

  it("shows the staff surface only while a staff grant is live", async () => {
    const live = await seedApplicant("surface-staff");
    const cycleId = await createCycle("surface-cycle", "Spring 2027", live.andrewId);
    await testDb.insert(permissionGrant).values({
      userId: live.andrewId,
      role: "org_admin",
      scope: "organization",
      teamId: null,
      cycleId,
      grantedBy: live.andrewId,
      createdAt: new Date(),
    });

    const response = await request(app).get("/v1/me").set(live.headers);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      applicant: true,
      staff: true,
      canAssignDirectors: false,
      adminSetup: false,
      staffCycles: [{ id: cycleId, name: "Spring 2027" }],
    });
  });

  it("returns every cycle covered by a live grant", async () => {
    const staff = await seedApplicant("surface-multi");
    const firstCycleId = await createCycle("surface-first", "Spring 2027", staff.andrewId);
    const secondCycleId = await createCycle("surface-second", "Fall 2027", staff.andrewId);
    await testDb.insert(permissionGrant).values({
      userId: staff.andrewId,
      role: "org_admin",
      scope: "organization",
      teamId: null,
      cycleId: firstCycleId,
      grantedBy: staff.andrewId,
      createdAt: new Date(),
    });
    await testDb.insert(permissionGrant).values({
      userId: staff.andrewId,
      role: "org_admin",
      scope: "organization",
      teamId: null,
      cycleId: secondCycleId,
      grantedBy: staff.andrewId,
      createdAt: new Date(),
    });

    const response = await request(app).get("/v1/me").set(staff.headers);

    expect(response.body.staffCycles).toEqual([
      { id: secondCycleId, name: "Fall 2027" },
      { id: firstCycleId, name: "Spring 2027" },
    ]);
  });

  it("excludes cycles whose grants are revoked or expired", async () => {
    const staff = await seedApplicant("surface-stale");
    const revokedCycleId = await createCycle("surface-revoked", "Revoked Cycle", staff.andrewId);
    const expiredCycleId = await createCycle("surface-expired", "Expired Cycle", staff.andrewId);
    await testDb.insert(permissionGrant).values({
      userId: staff.andrewId,
      role: "org_admin",
      scope: "organization",
      teamId: null,
      cycleId: revokedCycleId,
      grantedBy: staff.andrewId,
      createdAt: new Date(),
      revokedAt: new Date(Date.now() - 60_000),
    });
    await testDb.insert(permissionGrant).values({
      userId: staff.andrewId,
      role: "org_admin",
      scope: "organization",
      teamId: null,
      cycleId: expiredCycleId,
      grantedBy: staff.andrewId,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() - 60_000),
    });

    const response = await request(app).get("/v1/me").set(staff.headers);

    expect(response.body.staff).toBe(false);
    expect(response.body.staffCycles).toEqual([]);
  });

  it("shows setup to bootstrap admins without implying staff data access", async () => {
    const admin = await seedApplicant("surface-admin");
    const headers = authHeader({
      sub: `${admin.andrewId}-sub`,
      groups: [process.env["ADMIN_GROUP"] as string],
    });

    const response = await request(app).get("/v1/me").set(headers);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      applicant: true,
      staff: false,
      canAssignDirectors: false,
      // Nobody holds the office yet, so this group may fill it.
      canAppointDirector: true,
      adminSetup: true,
      staffCycles: [],
    });
  });

  it("shows cycle setup to organization admins", async () => {
    const admin = await seedApplicant("surface-org-admin");
    const cycleId = await createCycle("surface-org-cycle", "Spring 2027", admin.andrewId);
    await testDb.insert(permissionGrant).values({
      userId: admin.andrewId,
      role: "org_admin",
      scope: "organization",
      teamId: null,
      cycleId: null,
      grantedBy: admin.andrewId,
      createdAt: new Date(),
    });

    const response = await request(app).get("/v1/me").set(admin.headers);

    expect(response.body.adminSetup).toBe(true);
    expect(response.body.canAssignDirectors).toBe(true);
    expect(response.body.staffCycles).toEqual([{ id: cycleId, name: "Spring 2027" }]);
  });

  it("requires authentication", async () => {
    const response = await request(app).get("/v1/me");

    expect(response.status).toBe(401);
  });
});
