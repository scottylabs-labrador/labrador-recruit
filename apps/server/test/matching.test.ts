import { type MatchingPolicy, NO_MATCHING_POLICY } from "@recruit/common";
import {
  application,
  auditEvent,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  reviewAssignment,
  rubric,
  team,
} from "@recruit/db/schema";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app.ts";
import { planDistribution } from "../src/lib/planDistribution.ts";
import { seedAdversaries, seedApplicant, seedStaff } from "./fixtures.ts";
import { resetDb, testDb } from "./harness.ts";

const RETURNING = { label: "Returning", reviewerIds: ["ana", "ben"] };
const NEW = { label: "New", reviewerIds: ["cam", "dee", "eli"] };
const policy = (changes: Partial<MatchingPolicy> = {}): MatchingPolicy => ({
  ...NO_MATCHING_POLICY,
  pools: [RETURNING, NEW],
  ...changes,
});
const people = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ applicationId: `app-${i}`, applicantId: `student-${i}` }));

/** Who reads each application, existing readers not included. */
function readers(plan: ReturnType<typeof planDistribution>) {
  const byApplication = new Map<string, string[]>();
  for (const { applicationId, reviewerId } of plan.additions)
    byApplication.set(applicationId, [...(byApplication.get(applicationId) ?? []), reviewerId]);
  return byApplication;
}

describe("planning with a director's rules", () => {
  it("puts somebody from the group on every application and still balances the work", () => {
    const plan = planDistribution(
      "seed",
      2,
      policy({ atLeastFrom: [{ pool: "Returning", count: 1 }] }),
      people(30),
      [],
    );
    for (const ids of readers(plan).values()) {
      expect(ids).toHaveLength(2);
      expect(ids.some((id) => RETURNING.reviewerIds.includes(id))).toBe(true);
    }
    expect(plan).toMatchObject({ unfilled: 0, shortfalls: [] });
    const returning = plan.loads.filter((r) => RETURNING.reviewerIds.includes(r.reviewerId));
    expect(Math.abs(returning[0]!.added - returning[1]!.added)).toBeLessThanOrEqual(1);
  });

  it("keeps a pair apart, counting whoever already reads the application", () => {
    const plan = planDistribution("seed", 2, policy({ keepApart: [["ana", "ben"]] }), people(20), [
      { applicationId: "app-0", reviewerId: "ana", status: "submitted" },
    ]);
    expect(plan.unfilled).toBe(0);
    for (const [id, ids] of readers(plan)) {
      const all = id === "app-0" ? [...ids, "ana"] : ids;
      expect(all.includes("ana") && all.includes("ben")).toBe(false);
    }
  });

  it("finds the one pairing that works instead of giving up on the first try", () => {
    const plan = planDistribution(
      "seed",
      2,
      policy({
        pools: [NEW],
        keepApart: [
          ["cam", "dee"],
          ["cam", "eli"],
        ],
      }),
      people(5),
      [],
    );
    expect(plan.unfilled).toBe(0);
    for (const ids of readers(plan).values()) expect(ids.toSorted()).toEqual(["dee", "eli"]);
  });

  it("stops at the cap, counting work people already have", () => {
    const plan = planDistribution(
      "seed",
      1,
      policy({ pools: [RETURNING], maxPerReviewer: 3 }),
      people(8),
      [{ applicationId: "app-0", reviewerId: "ana", status: "assigned" }],
    );
    expect(plan.loads.every((r) => r.existing + r.added <= 3)).toBe(true);
    expect(plan).toMatchObject({ unfilled: 2, shortfalls: [{ pool: null, reads: 2 }] });
  });

  it("reports the rule it could not meet, and never fills that read from elsewhere", () => {
    const plan = planDistribution(
      "seed",
      2,
      policy({ atLeastFrom: [{ pool: "Returning", count: 1 }], maxPerReviewer: 2 }),
      people(6),
      [],
    );
    // Two returning reviewers with room for two each cover four of six.
    expect(plan.shortfalls).toContainEqual({ pool: "Returning", applications: 2, reads: 2 });
    for (const ids of readers(plan).values())
      if (!ids.some((id) => RETURNING.reviewerIds.includes(id)))
        expect(ids.length).toBeLessThanOrEqual(1);
  });

  it("reports a missed rule even when the application already has enough reads", () => {
    const plan = planDistribution(
      "seed",
      1,
      policy({ atLeastFrom: [{ pool: "Returning", count: 1 }] }),
      people(1),
      [{ applicationId: "app-0", reviewerId: "cam", status: "submitted" }],
    );
    expect(plan).toMatchObject({
      additions: [],
      unfilled: 0,
      shortfalls: [{ pool: "Returning", applications: 1, reads: 1 }],
    });
  });

  it("lets one person in two groups count for both", () => {
    const plan = planDistribution(
      "seed",
      2,
      policy({
        pools: [
          { label: "A", reviewerIds: ["ana"] },
          { label: "B", reviewerIds: ["ana", "ben"] },
        ],
        atLeastFrom: [
          { pool: "A", count: 1 },
          { pool: "B", count: 1 },
        ],
      }),
      people(1),
      [],
    );
    expect(plan).toMatchObject({ unfilled: 0, shortfalls: [] });
  });

  it("gives the same plan for the same seed, and copes with a big committee", () => {
    const big = policy({
      pools: [{ label: "All", reviewerIds: Array.from({ length: 60 }, (_, i) => `r${i}`) }],
      atLeastFrom: [{ pool: "All", count: 2 }],
      keepApart: [
        ["r1", "r2"],
        ["r3", "r4"],
      ],
    });
    const start = performance.now();
    const plan = planDistribution("seed", 4, big, people(500), []);
    expect(performance.now() - start).toBeLessThan(5000);
    expect(planDistribution("seed", 4, big, people(500), [])).toEqual(plan);
    const added = plan.loads.map((r) => r.added);
    expect(Math.max(...added) - Math.min(...added)).toBeLessThanOrEqual(2);
  });
});

describe("a committee's matching settings", () => {
  let base: string;
  let openingId: string;
  let callers: Awaited<ReturnType<typeof seedAdversaries>>;
  const now = new Date();
  const stamps = { createdAt: now, updatedAt: now };
  const deadline = new Date(now.getTime() + 10 * 86_400_000);
  const settings = (changes: Partial<MatchingPolicy> = {}, reads = 1) => ({
    reads,
    policy: { ...NO_MATCHING_POLICY, pools: [RETURNING], ...changes },
  });

  beforeEach(async () => {
    await resetDb();
    const owner = await seedApplicant("owner");
    const cycles = await testDb
      .insert(recruitmentCycle)
      .values(
        ["spring", "fall"].map((slug) => ({
          slug,
          name: slug,
          status: "reviewing" as const,
          reviewClosesAt: deadline,
          createdBy: owner.andrewId,
          ...stamps,
        })),
      )
      .returning({ id: recruitmentCycle.id });
    const teams = await testDb
      .insert(team)
      .values(["design", "labrador"].map((slug) => ({ slug, name: slug, ...stamps })))
      .returning({ id: team.id });
    const [opening] = await testDb
      .insert(recruitmentOpening)
      .values({ cycleId: cycles[0]!.id, teamId: teams[0]!.id, status: "closed", ...stamps })
      .returning({ id: recruitmentOpening.id });
    openingId = opening!.id;
    await testDb.insert(rubric).values({
      openingId,
      teamId: teams[0]!.id,
      version: 1,
      status: "active",
      createdBy: owner.andrewId,
      ...stamps,
    });
    callers = await seedAdversaries({
      teamId: teams[0]!.id,
      otherTeamId: teams[1]!.id,
      cycleId: cycles[0]!.id,
      otherCycleId: cycles[1]!.id,
    });
    for (const id of ["ana", "ben", "student"]) await seedApplicant(id);
    const [profile] = await testDb
      .insert(candidateProfile)
      .values({ userId: "student", cycleId: cycles[0]!.id, ...stamps })
      .returning({ id: candidateProfile.id });
    await testDb.insert(application).values({
      candidateProfileId: profile!.id,
      openingId,
      teamId: teams[0]!.id,
      status: "submitted",
      submittedAt: now,
      ...stamps,
    });
    base = `/v1/cycles/${cycles[0]!.id}/teams/${teams[0]!.id}`;
  });

  it("is read and changed by the committee's director and nobody below", async () => {
    const editor = await seedStaff("editor", {
      role: "question_editor",
      teamId: base.split("/")[5]!,
      cycleId: base.split("/")[3]!,
    });
    const { unauthenticated, director, ...others } = callers;
    await request(app).get(`${base}/matching`).set(unauthenticated).expect(401);
    for (const headers of [
      others.applicant,
      others.otherTeam,
      others.otherCycle,
      others.reviewer,
      others.revoked,
      others.expired,
      editor.headers,
    ]) {
      await request(app).get(`${base}/matching`).set(headers).expect(404);
      await request(app).put(`${base}/matching`).set(headers).send(settings()).expect(404);
    }

    const before = await request(app).get(`${base}/matching`).set(director).expect(200);
    expect(before.body).toEqual({
      reads: 3,
      policy: NO_MATCHING_POLICY,
      reviewClosesAt: deadline.toISOString(),
    });
    const saved = await request(app)
      .put(`${base}/matching`)
      .set(director)
      .send(settings({ pools: [{ label: "Returning", reviewerIds: ["BEN", "ana"] }] }))
      .expect(200);
    expect(saved.body).toMatchObject(settings());
    await request(app).get(`${base}/matching`).set(director).expect(200, saved.body);

    // Saving the same thing again is not a change, so it is not recorded twice.
    await request(app).put(`${base}/matching`).set(director).send(settings()).expect(200);
    const events = await testDb.select().from(auditEvent);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "opening.matching_policy_changed",
      metadataJson: { before: { reads: 3 }, after: { reads: 1 } },
    });
  });

  it("refuses a policy that cannot work and says every reason", async () => {
    const refused = await request(app)
      .put(`${base}/matching`)
      .set(callers.director)
      .send(settings({ atLeastFrom: [{ pool: "Gone", count: 1 }], maxPerReviewer: 0 }));
    expect(refused.status).toBe(422);
    expect(refused.body.message).toMatch(/no group called Gone.*whole number, 1 or more/);
    expect(await testDb.select().from(auditEvent)).toHaveLength(0);
  });

  it("assigns by the saved policy, with its finish-by date, and records the run", async () => {
    const distribute = (body: object) =>
      request(app).post(`${base}/distribution`).set(callers.director).send(body);
    expect((await distribute({})).body.message).toMatch(/Add at least one reviewer/);

    const dueAt = new Date(now.getTime() + 5 * 86_400_000).toISOString();
    const save = (body: object) =>
      request(app).put(`${base}/matching`).set(callers.director).send(body).expect(200);
    await save(settings({ dueAt }));
    const preview = await distribute({}).expect(200);
    expect(preview.body).toMatchObject({ applied: false, target: 1, shortfalls: [] });

    // A changed policy makes the old preview useless.
    await save(settings({ dueAt, maxPerReviewer: 4 }));
    await distribute({ token: preview.body.token }).expect(409);

    const again = await distribute({}).expect(200);
    await distribute({ token: again.body.token }).expect(200);
    const [assigned] = await testDb.select().from(reviewAssignment);
    expect(assigned!.dueAt?.toISOString()).toBe(dueAt);
    const runs = await testDb
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.action, "distribution.applied"));
    expect(runs).toHaveLength(1);
    expect(runs[0]!.metadataJson).toMatchObject({ reads: 1, assigned: 1, unfilled: 0 });
  });
});
