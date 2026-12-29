/**
 * What the database itself refuses about the test cycle (ADR 0014).
 *
 * These are the guarantees that hold even if a service has a bug, so each one is
 * checked against the shipped migrations.
 */
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { buildSandbox, clearSandbox } from "../src/sandbox.ts";
import {
  application,
  candidateProfile,
  recruitmentCycle,
  recruitmentOpening,
  review,
  sandboxViewAs,
  team,
  user,
} from "../src/schema/index.ts";
import { db, expectRejection, resetDb } from "./harness.ts";

const now = new Date();
const at = { createdAt: now, updatedAt: now };
const real = { cycleId: "", teamId: "" };

beforeEach(async () => {
  await resetDb();
  await db.insert(user).values({ id: "dev", name: "Dev", email: "dev@example.invalid", ...at });
  const [cycle] = await db
    .insert(recruitmentCycle)
    .values({ slug: "fall", name: "Fall", createdBy: "dev", ...at })
    .returning();
  const [committee] = await db
    .insert(team)
    .values({ slug: "labrador", name: "Labrador", ...at })
    .returning();
  real.cycleId = cycle!.id;
  real.teamId = committee!.id;
  await db.insert(recruitmentOpening).values({ cycleId: real.cycleId, teamId: real.teamId, ...at });
});

const build = (stage: "before" | "open" | "reviewing") =>
  buildSandbox(db as never, { createdBy: "dev", stage, now });
const testTeams = () => db.select().from(team).where(eq(team.isSandbox, true));

describe("the sandbox flag", () => {
  it("never changes, on a cycle, a team or an opening", async () => {
    const cycleId = await build("before");
    await expectRejection(
      () =>
        db
          .update(recruitmentCycle)
          .set({ isSandbox: true })
          .where(eq(recruitmentCycle.id, real.cycleId)),
      "23514",
    );
    await expectRejection(
      () =>
        db
          .update(recruitmentCycle)
          .set({ isSandbox: false })
          .where(eq(recruitmentCycle.id, cycleId)),
      "23514",
    );
    await expectRejection(
      () => db.update(team).set({ isSandbox: true }).where(eq(team.id, real.teamId)),
      "23514",
    );
    await expectRejection(
      () =>
        db
          .update(recruitmentOpening)
          .set({ isSandbox: true })
          .where(eq(recruitmentOpening.teamId, real.teamId)),
      "23514",
    );
    // Any other change to the same rows is ordinary.
    await db.update(team).set({ name: "Renamed" }).where(eq(team.id, real.teamId));
  });

  it("keeps test committees out of real cycles and real ones out of the test cycle", async () => {
    const cycleId = await build("before");
    const [test] = await testTeams();
    for (const isSandbox of [true, false]) {
      await expectRejection(
        () =>
          db.insert(recruitmentOpening).values({ cycleId, teamId: real.teamId, isSandbox, ...at }),
        "23503",
      );
      await expectRejection(
        () =>
          db
            .insert(recruitmentOpening)
            .values({ cycleId: real.cycleId, teamId: test!.id, isSandbox, ...at }),
        "23503",
      );
    }
  });

  it("allows one test cycle", async () => {
    await build("before");
    await expectRejection(
      () =>
        db
          .insert(recruitmentCycle)
          .values({ slug: "second", name: "Second", isSandbox: true, createdBy: "dev", ...at }),
      "23505",
    );
  });
});

describe("the changeable date", () => {
  it("cannot be set on a real cycle", async () => {
    await expectRejection(
      () =>
        db
          .update(recruitmentCycle)
          .set({ clockOffsetSeconds: 60 })
          .where(eq(recruitmentCycle.id, real.cycleId)),
      "23514",
    );
    const cycleId = await build("before");
    await db
      .update(recruitmentCycle)
      .set({ clockOffsetSeconds: -86_400 })
      .where(eq(recruitmentCycle.id, cycleId));
  });
});

describe("viewing as a role", () => {
  it("names a test committee, and none for an applicant", async () => {
    await build("before");
    const [test] = await testTeams();
    const view = { userId: "dev", startedAt: now };
    await expectRejection(
      () => db.insert(sandboxViewAs).values({ ...view, role: "reviewer", teamId: real.teamId }),
      "23503",
    );
    await expectRejection(
      () =>
        db
          .insert(sandboxViewAs)
          .values({ ...view, role: "reviewer", teamId: real.teamId, teamIsSandbox: false }),
      "23514",
    );
    await expectRejection(
      () => db.insert(sandboxViewAs).values({ ...view, role: "reviewer" }),
      "23514",
    );
    await expectRejection(
      () => db.insert(sandboxViewAs).values({ ...view, role: "applicant", teamId: test!.id }),
      "23514",
    );
    await db.insert(sandboxViewAs).values({ ...view, role: "reviewer", teamId: test!.id });
  });
});

describe("the made-up data", () => {
  it.each([
    ["before", "scheduled", 0, false],
    ["open", "open", 12, false],
    ["reviewing", "reviewing", 12, true],
  ] as const)("starts %s applications as %s", async (stage, status, people, reviews) => {
    const cycleId = await build(stage);
    const [cycle] = await db
      .select()
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.id, cycleId));
    expect(cycle).toMatchObject({ status, isSandbox: true, clockOffsetSeconds: 0 });
    const profiles = await db.select().from(candidateProfile);
    expect(profiles).toHaveLength(people);
    // No Andrew ID contains a hyphen, so none of these can be somebody's.
    expect(profiles.every((profile) => profile.userId.startsWith("test-"))).toBe(true);
    expect((await db.select().from(review)).length > 0).toBe(reviews);
    const emails = await db.select({ email: user.email }).from(user);
    expect(emails.every(({ email }) => email.endsWith(".invalid"))).toBe(true);
  });

  it("goes without touching a real row, and can be built again", async () => {
    await db
      .insert(user)
      .values({ id: "student", name: "Student", email: "student@example.invalid", ...at });
    const [profile] = await db
      .insert(candidateProfile)
      .values({ userId: "student", cycleId: real.cycleId, ...at })
      .returning();
    const [opening] = await db.select().from(recruitmentOpening);
    await db.insert(application).values({
      candidateProfileId: profile!.id,
      openingId: opening!.id,
      teamId: real.teamId,
      ...at,
    });
    await build("reviewing");
    await clearSandbox(db as never);
    expect(await db.select().from(recruitmentCycle)).toHaveLength(1);
    expect(await db.select().from(team)).toHaveLength(1);
    expect(await db.select().from(application)).toHaveLength(1);
    await build("open");
    expect(await testTeams()).toHaveLength(2);
  });
});
