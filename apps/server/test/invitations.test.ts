import {
  auditEvent,
  invitation,
  permissionGrant,
  recruitmentCycle,
  team,
  user,
} from "@recruit/db/schema";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { authHeader, seedApplicant, seedStaff } from "./fixtures.ts";
import { testDb } from "./harness.ts";

let cycleId: string;
let teamId: string;
const now = new Date();

beforeEach(async () => {
  await testDb.insert(user).values({
    id: "owner",
    name: "Owner",
    email: "owner@andrew.cmu.edu",
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  const [cycle] = await testDb
    .insert(recruitmentCycle)
    .values({
      slug: "spring-2027",
      name: "Spring 2027",
      status: "draft",
      timeZone: "America/New_York",
      opensAt: now,
      closesAt: new Date(now.getTime() + 86400000),
      maxCommitteesPerApplicant: 3,
      createdBy: "owner",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: recruitmentCycle.id });
  cycleId = cycle!.id;
  const [createdTeam] = await testDb
    .insert(team)
    .values({ slug: "labrador", name: "Labrador", displayOrder: 1, createdAt: now, updatedAt: now })
    .returning({ id: team.id });
  teamId = createdTeam!.id;
});

async function issueAsDirector(email = "newperson@andrew.cmu.edu", roles = ["reviewer"]) {
  const director = await seedStaff("director", { role: "committee_director", teamId, cycleId });
  return request(app)
    .post(`/v1/teams/${teamId}/invitations`)
    .set(director.headers)
    .send({ email, cycleId, roles });
}

describe("invitation and grant lifecycle", () => {
  it("denies callers without authority and prevents directors appointing directors", async () => {
    const applicant = await seedApplicant("applicant");
    const denied = await request(app)
      .post(`/v1/teams/${teamId}/invitations`)
      .set(applicant.headers)
      .send({ email: "x@andrew.cmu.edu", cycleId, roles: ["reviewer"] });
    expect(denied.status).toBe(404);
    const admin = await seedApplicant("bootstrap-only");
    const adminHeaders = authHeader({
      sub: "bootstrap-only-sub",
      groups: [process.env["ADMIN_GROUP"]!],
    });
    const adminInvite = await request(app)
      .post(`/v1/teams/${teamId}/invitations`)
      .set(adminHeaders)
      .send({ email: "x@andrew.cmu.edu", cycleId, roles: ["committee_director"] });
    expect(adminInvite.status).toBe(404);
    expect(admin.andrewId).toBe("bootstrap-only");
    const directorAttempt = await issueAsDirector("x@andrew.cmu.edu", ["committee_director"]);
    expect(directorAttempt.status).toBe(404);
  });

  it("keeps director lookup and rosters away from students and team directors", async () => {
    const student = await seedApplicant("student");
    const lead = await seedStaff("lead", { role: "committee_director", teamId, cycleId });
    for (const person of [student, lead]) {
      await request(app)
        .post("/v1/grants/directors/lookup")
        .set(person.headers)
        .send({ cycleId, teamId, query: "owner" })
        .expect(404);
      await request(app)
        .get("/v1/grants/directors/" + cycleId)
        .set(person.headers)
        .expect(404);
    }
    const admin = await seedStaff("org", { role: "org_admin" });
    const roster = await request(app)
      .get("/v1/grants/directors/" + cycleId)
      .set(admin.headers)
      .expect(200);
    expect(roster.body).toEqual([expect.objectContaining({ id: "lead", teamId })]);
  });
  it("accepts once for the verified recipient and audits the grant", async () => {
    const issued = await issueAsDirector();
    expect(issued.status).toBe(201);
    const { token } = issued.body as { token: string };
    const stored = await testDb.select().from(invitation);
    expect(stored[0]?.tokenHash).not.toBe(token);
    const preview = await request(app).get(`/v1/invitations/${token}`);
    expect(preview.status).toBe(200);
    const recipient = await seedApplicant("newperson");
    const accepted = await request(app)
      .post(`/v1/invitations/${token}/accept`)
      .set(recipient.headers);
    expect(accepted.status).toBe(200);
    const replay = await request(app)
      .post(`/v1/invitations/${token}/accept`)
      .set(recipient.headers);
    expect(replay.status).toBe(404);
    const grants = await testDb
      .select()
      .from(permissionGrant)
      .where(eq(permissionGrant.userId, "newperson"));
    expect(grants.map((grant) => grant.role)).toEqual(["reviewer"]);
    const events = await testDb.select().from(auditEvent);
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining(["invitation.issued", "invitation.accepted", "grant.created"]),
    );
  });

  it("rejects a forwarded link and fails if the inviter's live grant was revoked", async () => {
    const issued = await issueAsDirector();
    const { token } = issued.body as { token: string };
    const wrongRecipient = await seedApplicant("otherperson");
    expect(
      (await request(app).post(`/v1/invitations/${token}/accept`).set(wrongRecipient.headers))
        .status,
    ).toBe(404);

    await testDb
      .update(permissionGrant)
      .set({ revokedAt: new Date() })
      .where(eq(permissionGrant.userId, "director"));
    const intendedRecipient = await seedApplicant("newperson");
    expect(
      (await request(app).post(`/v1/invitations/${token}/accept`).set(intendedRecipient.headers))
        .status,
    ).toBe(404);
    expect(
      (await testDb.select().from(permissionGrant).where(eq(permissionGrant.userId, "newperson")))
        .length,
    ).toBe(0);
  });

  it("does not issue or accept cycle grants after the cycle is archived", async () => {
    const issued = await issueAsDirector();
    expect(issued.status).toBe(201);
    await testDb
      .update(recruitmentCycle)
      .set({ status: "archived" })
      .where(eq(recruitmentCycle.id, cycleId));

    const secondIssue = await request(app)
      .post(`/v1/teams/${teamId}/invitations`)
      .set(authHeader({ sub: "director-sub" }))
      .send({ email: "another@andrew.cmu.edu", cycleId, roles: ["reviewer"] });
    expect(secondIssue.status).toBe(422);
    const { token } = issued.body as { token: string };
    const recipient = await seedApplicant("newperson");
    const accepted = await request(app)
      .post(`/v1/invitations/${token}/accept`)
      .set(recipient.headers);
    expect(accepted.status).toBe(422);
    expect(
      await testDb.select().from(permissionGrant).where(eq(permissionGrant.userId, "newperson")),
    ).toHaveLength(0);
  });

  it("allows only org admins to create director grants and records the bootstrap", async () => {
    const root = await seedApplicant("root");
    const rootHeaders = authHeader({ sub: "root-sub", groups: [process.env["ADMIN_GROUP"]!] });
    const bootstrap = await request(app)
      .post("/v1/admin/bootstrap/org-admin")
      .set(rootHeaders)
      .send({ userId: "root" });
    expect(bootstrap.status).toBe(201);
    expect((await testDb.select().from(auditEvent)).map((event) => event.action)).toContain(
      "grant.bootstrap_created",
    );
    await seedApplicant("target");
    const issued = await request(app)
      .post("/v1/grants")
      .set(root.headers)
      .send({ userId: "target", role: "committee_director", teamId, cycleId });
    expect(issued.status).toBe(201);
    const deniedAdmin = await request(app)
      .post("/v1/grants")
      .set(rootHeaders)
      .send({ userId: "target", role: "reviewer", teamId, cycleId });
    expect(deniedAdmin.status).toBe(404);
  });

  it("revokes pending invitations and helper grants with audit events", async () => {
    const issued = await issueAsDirector();
    const invitationId = issued.body.invitationId as string;
    const director = await seedStaff("other-director", {
      role: "committee_director",
      teamId,
      cycleId,
    });
    expect(
      (
        await request(app)
          .delete(`/v1/cycles/${cycleId}/invitations/${invitationId}`)
          .set(director.headers)
      ).status,
    ).toBe(204);
    expect((await request(app).get(`/v1/invitations/${issued.body.token}`)).status).toBe(404);

    const helper = await seedApplicant("helper");
    const granted = await request(app)
      .post("/v1/grants")
      .set(director.headers)
      .send({ userId: helper.andrewId, role: "reviewer", teamId, cycleId });
    expect(granted.status).toBe(201);
    expect(
      (
        await request(app)
          .delete(`/v1/cycles/${cycleId}/grants/${granted.body.grantId}`)
          .set(director.headers)
      ).status,
    ).toBe(204);
    const grantRows = await testDb
      .select()
      .from(permissionGrant)
      .where(eq(permissionGrant.userId, helper.andrewId));
    expect(grantRows[0]?.revokedAt).toBeInstanceOf(Date);
    const actions = (await testDb.select().from(auditEvent)).map((event) => event.action);
    expect(actions).toContain("invitation.revoked");
    expect(actions).toContain("grant.revoked");
  });
});
