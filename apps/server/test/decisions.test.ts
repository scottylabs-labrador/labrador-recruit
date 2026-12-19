import {
  application,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  team,
} from "@recruit/db/schema";
import request from "supertest";
import { expect, it } from "vitest";

import { app } from "../src/app.ts";
import { seedApplicant, seedStaff } from "./fixtures.ts";
import { testDb } from "./harness.ts";

it("keeps decisions scoped and private until the organization releases all committees together", async () => {
  const now = new Date();
  const timestamps = { createdAt: now, updatedAt: now };
  const admin = await seedStaff("decision-admin", { role: "org_admin" });
  const applicant = await seedApplicant("decision-student");
  const other = await seedApplicant("decision-other");
  const [cycle] = await testDb
    .insert(recruitmentCycle)
    .values({
      ...timestamps,
      name: "Winter",
      slug: "winter",
      status: "reviewing",
      createdBy: admin.andrewId,
      opensAt: new Date(Date.now() - 86400000),
      closesAt: new Date(Date.now() - 60000),
    })
    .returning();
  const cycleId = cycle!.id;
  const [profile] = await testDb
    .insert(candidateProfile)
    .values({ ...timestamps, cycleId, userId: applicant.andrewId })
    .returning();
  const path = `/v1/cycles/${cycleId}`;
  async function committee(name: string) {
    const [unit] = await testDb
      .insert(team)
      .values({ ...timestamps, name, slug: name.toLowerCase() })
      .returning();
    const teamId = unit!.id;
    const director = await seedStaff(name.toLowerCase() + "-director", {
      role: "committee_director",
      cycleId,
      teamId,
    });
    const [opening] = await testDb
      .insert(recruitmentOpening)
      .values({ ...timestamps, cycleId, teamId, status: "closed" })
      .returning();
    const [entry] = await testDb
      .insert(application)
      .values({
        ...timestamps,
        teamId,
        openingId: opening!.id,
        candidateProfileId: profile!.id,
        status: "submitted",
        submittedAt: now,
      })
      .returning();
    const url = `${path}/teams/${teamId}/decisions`;
    const id = entry!.id;
    return {
      url,
      id,
      headers: director.headers,
      save: (outcome: string, expected = "pending") =>
        request(app)
          .patch(url + "/" + id)
          .set(director.headers)
          .send({ outcome, expected }),
    };
  }
  const design = await committee("Design");
  const lab = await committee("Labrador");
  const release = path + "/decisions/release";
  const results = "/v1/me/decisions";
  await request(app).get(design.url).set(lab.headers).expect(404);
  await request(app).get(design.url).set(admin.headers).expect(404);
  await request(app).get(design.url).set(applicant.headers).expect(404);
  await request(app)
    .patch(design.url + "/" + lab.id)
    .set(design.headers)
    .send({ outcome: "offered", expected: "pending" })
    .expect(404);
  await request(app).post(release).set(design.headers).expect(404);
  await design.save("offered").expect(200);
  await design.save("rejected").expect(409);
  await request(app).get(results).set(applicant.headers).expect(200, []);
  await request(app).post(release).set(admin.headers).expect(409);
  const view = await request(app).get(lab.url).set(lab.headers).expect(200);
  expect(view.body.rows).toEqual([
    {
      applicationId: lab.id,
      name: expect.any(String),
      outcome: "pending",
      otherOffers: ["Design"],
    },
  ]);
  await design.save("pending", "offered").expect(200);
  await design.save("rejected").expect(200);
  const updated = await request(app).get(lab.url).set(lab.headers).expect(200);
  expect(updated.body.rows[0].otherOffers).toEqual([]);
  await lab.save("waitlisted").expect(200);
  const board = await request(app)
    .get(path + "/decisions")
    .set(admin.headers)
    .expect(200);
  expect(board.body.rows).toEqual([
    { committee: "Design", offered: 0, waitlisted: 0, rejected: 1, pending: 0 },
    { committee: "Labrador", offered: 0, waitlisted: 1, rejected: 0, pending: 0 },
  ]);
  await request(app).get(results).set(applicant.headers).expect(200, []);
  await request(app).post(release).set(admin.headers).expect(200);
  await request(app).post(release).set(admin.headers).expect(409);
  await lab.save("pending", "waitlisted").expect(409);
  await request(app).get(results).set(other.headers).expect(200, []);
  await request(app)
    .get(results)
    .set(applicant.headers)
    .expect(200, [
      { applicationId: design.id, cycle: "Winter", committee: "Design", outcome: "rejected" },
      { applicationId: lab.id, cycle: "Winter", committee: "Labrador", outcome: "waitlisted" },
    ]);
});
