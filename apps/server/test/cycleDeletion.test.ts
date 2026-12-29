import {
  application,
  auditEvent,
  candidateProfile,
  form,
  formResponse,
  formVersion,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
  team,
} from "@recruit/db/schema";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { authHeader, seedApplicant, seedStaff } from "./fixtures.ts";
import { resetDb, testDb } from "./harness.ts";

let org: Awaited<ReturnType<typeof seedStaff>>;
let student: Awaited<ReturnType<typeof seedApplicant>>;
let ids: { cycle: string; other: string; team: string; opening: string; version: string };

const now = new Date();
const url = (id: string) => `/v1/admin/cycles/${id}`;

beforeEach(async () => {
  await resetDb();
  org = await seedStaff("orgadmin", { role: "org_admin" });
  student = await seedApplicant("student");
  const stamps = { createdAt: now, updatedAt: now };
  const cycles = await testDb
    .insert(recruitmentCycle)
    .values(
      ["spring-2027", "fall-2027"].map((slug) => ({
        slug,
        name: slug,
        status: "open" as const,
        createdBy: org.andrewId,
        ...stamps,
      })),
    )
    .returning({ id: recruitmentCycle.id });
  const [design] = await testDb
    .insert(team)
    .values({ slug: "design", name: "Design", ...stamps })
    .returning({ id: team.id });
  const [opening] = await testDb
    .insert(recruitmentOpening)
    .values({ cycleId: cycles[0]!.id, teamId: design!.id, status: "open", ...stamps })
    .returning({ id: recruitmentOpening.id });
  const [common] = await testDb
    .insert(form)
    .values({ cycleId: cycles[0]!.id, kind: "common", title: "Shared", ...stamps })
    .returning({ id: form.id });
  const [version] = await testDb
    .insert(formVersion)
    .values({
      formId: common!.id,
      version: 1,
      status: "published",
      publishedAt: now,
      createdBy: org.andrewId,
      ...stamps,
    })
    .returning({ id: formVersion.id });
  ids = {
    cycle: cycles[0]!.id,
    other: cycles[1]!.id,
    team: design!.id,
    opening: opening!.id,
    version: version!.id,
  };
});

async function profile() {
  const [row] = await testDb
    .insert(candidateProfile)
    .values({ userId: student.andrewId, cycleId: ids.cycle, createdAt: now, updatedAt: now })
    .returning({ id: candidateProfile.id });
  return row!.id;
}

describe("deleting a cycle (ADR 0015)", () => {
  it("shows what goes, removes only that cycle, and keeps the committee and the audit trail", async () => {
    await seedStaff("director", {
      role: "committee_director",
      teamId: ids.team,
      cycleId: ids.cycle,
    });
    await profile();

    const summary = await request(app)
      .get(`${url(ids.cycle)}/deletion`)
      .set(org.headers)
      .expect(200);
    expect(summary.body).toEqual({
      name: "spring-2027",
      deletable: true,
      applicants: 0,
      visitors: 1,
      committees: 1,
      forms: 1,
      staffGrants: 1,
      invitations: 0,
    });

    await request(app).delete(url(ids.cycle)).set(org.headers).expect(204);

    const left = await testDb.select({ id: recruitmentCycle.id }).from(recruitmentCycle);
    expect(left).toEqual([{ id: ids.other }]);
    expect(await testDb.select().from(team)).toHaveLength(1);
    expect(await testDb.select().from(candidateProfile)).toHaveLength(0);
    expect(await testDb.select().from(form)).toHaveLength(0);
    // The organization grant has no cycle, so it survives.
    expect(await testDb.select().from(permissionGrant)).toHaveLength(1);
    const events = await testDb.select().from(auditEvent);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "cycle.deleted",
      actorUserId: org.andrewId,
      cycleId: ids.cycle,
      metadataJson: { name: "spring-2027", status: "open", committees: 1 },
    });
  });

  it.each(["an unsubmitted application", "one saved shared answer"])(
    "refuses once a student has %s",
    async (what) => {
      const candidateProfileId = await profile();
      const stamps = { createdAt: now, updatedAt: now };
      if (what.includes("application"))
        await testDb.insert(application).values({
          candidateProfileId,
          openingId: ids.opening,
          teamId: ids.team,
          ...stamps,
        });
      else
        await testDb
          .insert(formResponse)
          .values({ formVersionId: ids.version, candidateProfileId, ...stamps });

      const summary = await request(app)
        .get(`${url(ids.cycle)}/deletion`)
        .set(org.headers);
      expect(summary.body).toMatchObject({ deletable: false, applicants: 1, visitors: 0 });
      const refused = await request(app).delete(url(ids.cycle)).set(org.headers);
      expect(refused.status).toBe(409);
      expect(refused.body.message).toContain("Students have started applications in spring-2027");
      expect(await testDb.select().from(recruitmentCycle)).toHaveLength(2);
      expect(await testDb.select().from(auditEvent)).toHaveLength(0);
    },
  );

  it("answers 404 to everybody who is not an organization admin", async () => {
    const director = await seedStaff("director", {
      role: "committee_director",
      teamId: ids.team,
      cycleId: ids.cycle,
    });
    const keycloakAdmin = await seedApplicant("bootstrap");
    const callers = [
      student.headers,
      director.headers,
      authHeader({ sub: `${keycloakAdmin.andrewId}-sub`, groups: [process.env["ADMIN_GROUP"]!] }),
    ];
    for (const headers of callers) {
      await request(app)
        .get(`${url(ids.cycle)}/deletion`)
        .set(headers)
        .expect(404);
      await request(app).delete(url(ids.cycle)).set(headers).expect(404);
    }
    expect((await request(app).delete(url(ids.cycle))).status).toBe(401);
    await request(app).delete(url("not-an-id")).set(org.headers).expect(404);
    expect(await testDb.select().from(recruitmentCycle)).toHaveLength(2);
  });
});
