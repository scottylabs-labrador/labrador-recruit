import { defineAbilityFor } from "@recruit/access-control";
import {
  application,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  team,
} from "@recruit/db/schema";
import { eq } from "drizzle-orm";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { committeeBoard } from "../src/services/decisionService.ts";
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

describe("seeing which other committees accepted an applicant", () => {
  const now = new Date();
  const timestamps = { createdAt: now, updatedAt: now };

  /** Three committees in one cycle, each with a director, and people who applied to some. */
  async function season(applicants: Record<string, string[]>) {
    const [cycle] = await testDb
      .insert(recruitmentCycle)
      .values({
        ...timestamps,
        name: "Winter",
        slug: "winter",
        status: "reviewing",
        createdBy: (await seedStaff("season-admin", { role: "org_admin" })).andrewId,
        opensAt: new Date(Date.now() - 86400000),
        closesAt: new Date(Date.now() - 60000),
      })
      .returning();
    const cycleId = cycle!.id;
    const committees: Record<
      string,
      { teamId: string; openingId: string; url: string; headers: Record<string, string> }
    > = {};
    for (const name of ["Design", "Events", "Labrador"]) {
      const [unit] = await testDb
        .insert(team)
        .values({ ...timestamps, name, slug: name.toLowerCase() })
        .returning();
      const teamId = unit!.id;
      const [opening] = await testDb
        .insert(recruitmentOpening)
        .values({ ...timestamps, cycleId, teamId, status: "closed" })
        .returning();
      const director = await seedStaff(name.toLowerCase() + "-director", {
        role: "committee_director",
        cycleId,
        teamId,
      });
      committees[name] = {
        teamId,
        openingId: opening!.id,
        url: `/v1/cycles/${cycleId}/teams/${teamId}/decisions`,
        headers: director.headers,
      };
    }
    const ids: Record<string, Record<string, string>> = {};
    for (const [person, applied] of Object.entries(applicants)) {
      if (!person.endsWith("-director")) await seedApplicant(person);
      const [profile] = await testDb
        .insert(candidateProfile)
        .values({ ...timestamps, cycleId, userId: person })
        .returning();
      ids[person] = {};
      for (const name of applied) {
        const [entry] = await testDb
          .insert(application)
          .values({
            ...timestamps,
            teamId: committees[name]!.teamId,
            openingId: committees[name]!.openingId,
            candidateProfileId: profile!.id,
            status: "submitted",
            submittedAt: now,
          })
          .returning();
        ids[person][name] = entry!.id;
      }
    }
    function decide(name: string, person: string, outcome: string, expected = "pending") {
      return request(app)
        .patch(`${committees[name]!.url}/${ids[person]![name]}`)
        .set(committees[name]!.headers)
        .send({ outcome, expected })
        .expect(200);
    }
    function board(name: string) {
      return request(app).get(committees[name]!.url).set(committees[name]!.headers).expect(200);
    }
    return { cycleId, committees, ids, decide, board };
  }

  it("names every accepting committee, and only for the director's own applicants", async () => {
    const { decide, board } = await season({
      avery: ["Design", "Events", "Labrador"],
      blake: ["Design"],
    });
    await decide("Events", "avery", "offered");
    await decide("Design", "avery", "offered");
    await decide("Design", "blake", "offered");

    const labrador = await board("Labrador");

    expect(labrador.body.rows).toHaveLength(1);
    expect(labrador.body.rows[0]).toMatchObject({
      name: "avery",
      outcome: "pending",
      otherOffers: ["Design", "Events"],
    });
    expect(JSON.stringify(labrador.body)).not.toContain("blake");
    // A committee's own acceptance is its outcome, not somebody else's.
    const design = await board("Design");
    expect(design.body.rows.map((row: { otherOffers: string[] }) => row.otherOffers)).toEqual([
      ["Events"],
      [],
    ]);
  });

  it("says nothing about a pending, waitlisted, rejected or withdrawn application", async () => {
    const { decide, board, ids } = await season({
      avery: ["Design", "Events", "Labrador"],
      blake: ["Design", "Labrador"],
      casey: ["Design", "Labrador"],
    });
    await decide("Design", "avery", "waitlisted");
    await decide("Events", "avery", "rejected");
    await decide("Design", "casey", "offered");
    await testDb
      .update(application)
      .set({ withdrawnAt: now })
      .where(eq(application.id, ids["casey"]!["Design"]!));

    const { body } = await board("Labrador");

    expect(body.rows).toHaveLength(3);
    for (const row of body.rows) {
      expect(row.otherOffers).toEqual([]);
      expect(Object.keys(row).sort()).toEqual(["applicationId", "name", "otherOffers", "outcome"]);
    }
    expect(JSON.stringify(body)).not.toMatch(/design|events|waitlisted|rejected/i);
  });

  it("refuses reviewers, question editors, other cycles' directors and anonymous callers", async () => {
    const { committees, cycleId, decide } = await season({ avery: ["Design", "Labrador"] });
    await decide("Design", "avery", "offered");
    const { teamId, url } = committees["Labrador"]!;
    const [past] = await testDb
      .insert(recruitmentCycle)
      .values({
        ...timestamps,
        name: "Last year",
        slug: "last-year",
        status: "archived",
        createdBy: "season-admin",
      })
      .returning();

    for (const [id, role, cycle] of [
      ["lab-reviewer", "reviewer", cycleId],
      ["lab-editor", "question_editor", cycleId],
      ["lab-former", "committee_director", past!.id],
    ] as const) {
      const { headers } = await seedStaff(id, { role, teamId, cycleId: cycle });
      const res = await request(app).get(url).set(headers).expect(404);
      expect(JSON.stringify(res.body)).not.toContain("Design");
    }
    await request(app).get(url).expect(401);
  });

  it("does not tell a director who applied about their own result", async () => {
    const { decide, board } = await season({ "labrador-director": ["Design", "Labrador"] });
    await decide("Design", "labrador-director", "offered");

    expect((await board("Labrador")).body.rows).toEqual([]);
  });

  it("narrows by the caller's own rule in the query, not only at the route", async () => {
    const { committees, cycleId, decide } = await season({ avery: ["Design", "Labrador"] });
    await decide("Design", "avery", "offered");
    const designDirector = defineAbilityFor({
      id: "design-director",
      role: "user",
      cycleId,
      grants: [
        {
          role: "committee_director",
          scope: "team",
          teamId: committees["Design"]!.teamId,
          cycleId,
        },
      ],
      assignedApplicationIds: [],
      unblindedApplicationIds: [],
      visibleCandidateProfileIds: [],
    });

    const board = await committeeBoard(
      designDirector,
      cycleId,
      committees["Labrador"]!.teamId,
      "design-director",
    );

    expect(board.rows).toEqual([]);
  });

  it("keeps the label out of the rankings payload and its saved snapshots", async () => {
    const { committees, cycleId, decide } = await season({ avery: ["Design", "Labrador"] });
    await decide("Design", "avery", "offered");
    const { teamId, headers } = committees["Labrador"]!;
    const url = `/v1/cycles/${cycleId}/teams/${teamId}/rankings`;
    await request(app)
      .post(url + "/snapshots")
      .set(headers)
      .expect(200);

    const { body } = await request(app).get(url).set(headers).expect(200);

    expect(body.snapshots).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain("Design");
  });
});
