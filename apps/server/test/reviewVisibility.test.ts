/**
 * Who sees which review-side rows, proven in SQL.
 *
 * Track B's two guarantees are that one committee never sees another's
 * applicants and that a reviewer never sees a peer's review before submitting
 * their own. `packages/access-control` proves the *rules*; this proves the
 * *predicates* — real migrations, the real resolver, `drizzleWhere` compiled
 * against the real tables, and the rows that actually come back. A component
 * that does not render a peer review is not the same as a query that does not
 * return it.
 *
 * Two committees throughout. ADR 0006 is explicit that the failure it guards
 * against passes every test whose fixture has one team in it.
 */
import { defineAbilityFor, drizzleWhere, NotPermittedError } from "@recruit/access-control";
import type { Action, Subject } from "@recruit/access-control";
import {
  application,
  candidateProfile,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  rubric,
  team,
} from "@recruit/db/schema";
import { and, eq, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTableWithColumns, TableConfig } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it } from "vitest";

import { resolveScopedUser } from "../src/lib/scopedUser.ts";
import { seedApplicant, seedStaff } from "./fixtures.ts";
import { testDb } from "./harness.ts";

const now = new Date();

let cycleId: string;
let labrador: { teamId: string; openingId: string; rubricId: string };
let design: { teamId: string; openingId: string; rubricId: string };

/** Application ids, by who applied where. */
let apps: {
  aquinnLabrador: string;
  aquinnDesign: string;
  bparkLabrador: string;
  cvanceDesign: string;
};
/** Profile ids. `aquinn` applied to both committees; the others to one each. */
let profiles: { aquinn: string; bpark: string; cvance: string };

beforeEach(async () => {
  // Staff, with their grants. `seedStaff` is the persona fixture every suite
  // shares, so these are the same adversaries the HTTP tests use.
  await seedApplicant("rjones");
  const [cycle] = await testDb
    .insert(recruitmentCycle)
    .values({
      slug: "spring-2027",
      name: "Spring 2027",
      status: "reviewing",
      createdBy: "rjones",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: recruitmentCycle.id });
  cycleId = cycle!.id;

  labrador = await committee("labrador");
  design = await committee("design");

  await seedStaff("mokafor", { role: "committee_director", teamId: labrador.teamId, cycleId });
  await seedStaff("jtanaka", { role: "committee_director", teamId: design.teamId, cycleId });
  await seedStaff("lhaddad", { role: "reviewer", teamId: labrador.teamId, cycleId });
  await seedStaff("osorensen", { role: "reviewer", teamId: labrador.teamId, cycleId });
  await seedStaff("rmbeki", { role: "reviewer", teamId: design.teamId, cycleId });
  await seedStaff("eeditor", { role: "question_editor", teamId: labrador.teamId, cycleId });

  // Applicants.
  const aquinn = await applicantProfile("aquinn");
  const bpark = await applicantProfile("bpark");
  const cvance = await applicantProfile("cvance");
  profiles = { aquinn, bpark, cvance };
  apps = {
    aquinnLabrador: await apply(aquinn, labrador),
    aquinnDesign: await apply(aquinn, design),
    bparkLabrador: await apply(bpark, labrador),
    cvanceDesign: await apply(cvance, design),
  };

  // Labrador: two reviewers on aquinn, one of them on bpark too. Design: one.
  await assign(apps.aquinnLabrador, labrador, "lhaddad");
  await assign(apps.aquinnLabrador, labrador, "osorensen", "submitted");
  await assign(apps.bparkLabrador, labrador, "osorensen", "submitted");
  await assign(apps.aquinnDesign, design, "rmbeki", "submitted");
});

async function committee(slug: string) {
  const [t] = await testDb
    .insert(team)
    .values({ slug, name: slug, createdAt: now, updatedAt: now })
    .returning({ id: team.id });
  const [opening] = await testDb
    .insert(recruitmentOpening)
    .values({ cycleId, teamId: t!.id, status: "closed", createdAt: now, updatedAt: now })
    .returning({ id: recruitmentOpening.id });
  const [r] = await testDb
    .insert(rubric)
    .values({
      openingId: opening!.id,
      teamId: t!.id,
      version: 1,
      status: "active",
      createdBy: "rjones",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: rubric.id });
  return { teamId: t!.id, openingId: opening!.id, rubricId: r!.id };
}

async function applicantProfile(andrewId: string): Promise<string> {
  await seedApplicant(andrewId);
  const [profile] = await testDb
    .insert(candidateProfile)
    .values({ userId: andrewId, cycleId, createdAt: now, updatedAt: now })
    .returning({ id: candidateProfile.id });
  return profile!.id;
}

async function apply(profileId: string, to: { teamId: string; openingId: string }) {
  const [row] = await testDb
    .insert(application)
    .values({
      candidateProfileId: profileId,
      openingId: to.openingId,
      teamId: to.teamId,
      status: "under_review",
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: application.id });
  return row!.id;
}

/** An assignment and its review, in the given state. */
async function assign(
  applicationId: string,
  to: { teamId: string; rubricId: string },
  reviewerId: string,
  state: "draft" | "submitted" = "draft",
) {
  const [assignment] = await testDb
    .insert(reviewAssignment)
    .values({
      applicationId,
      teamId: to.teamId,
      reviewerId,
      assignedBy: "rjones",
      status: state === "submitted" ? "submitted" : "in_progress",
      assignedAt: now,
    })
    .returning({ id: reviewAssignment.id });
  await testDb.insert(review).values({
    assignmentId: assignment!.id,
    applicationId,
    reviewerId,
    teamId: to.teamId,
    rubricId: to.rubricId,
    status: state,
    submittedAt: state === "submitted" ? now : null,
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * The rows a caller's compiled predicate admits — or `"not permitted"` when
 * they hold no rule at all for the action.
 *
 * Exactly the path a service takes: resolve the caller for the cycle, build
 * the ability, compile, query. Nothing is filtered after the query.
 */
async function visible<T extends TableConfig>(
  userId: string,
  action: Action,
  subject: Subject,
  table: PgTableWithColumns<T>,
): Promise<string[] | "not permitted"> {
  const scoped = await resolveScopedUser({ id: userId, role: "user" }, cycleId);
  let where: SQL | undefined;
  try {
    where = drizzleWhere(defineAbilityFor(scoped), action, subject, table);
  } catch (error) {
    if (error instanceof NotPermittedError) {
      return "not permitted";
    }
    throw error;
  }
  // Every table here has a uuid `id`; the cast is only to reach it generically.
  const id = (table as unknown as { id: AnyPgColumn }).id;
  const rows: { id: unknown }[] = await testDb
    .select({ id })
    .from(table as PgTableWithColumns<TableConfig>)
    .where(where);
  return rows.map((row) => String(row.id)).sort();
}

async function reviewsBy(...pairs: [string, string][]): Promise<string[]> {
  const ids: string[] = [];
  for (const [reviewerId, applicationId] of pairs) {
    const [row] = await testDb
      .select({ id: review.id })
      .from(review)
      .where(and(eq(review.reviewerId, reviewerId), eq(review.applicationId, applicationId)));
    ids.push(row!.id);
  }
  return ids.sort();
}

describe("rubrics", () => {
  it("shows a director their own committee's rubric and not another's", async () => {
    expect(await visible("mokafor", "read", "Rubric", rubric)).toEqual([labrador.rubricId]);
    expect(await visible("jtanaka", "read", "Rubric", rubric)).toEqual([design.rubricId]);
  });

  it("shows a reviewer and a question editor their own committee's rubric only", async () => {
    expect(await visible("lhaddad", "read", "Rubric", rubric)).toEqual([labrador.rubricId]);
    expect(await visible("eeditor", "read", "Rubric", rubric)).toEqual([labrador.rubricId]);
  });

  it("shows a CMU person with no grant nothing", async () => {
    expect(await visible("aquinn", "read", "Rubric", rubric)).toBe("not permitted");
  });
});

describe("review assignments", () => {
  it("shows a director their own committee's assignments and none of another's", async () => {
    const labradorAssignments = await testDb
      .select({ id: reviewAssignment.id })
      .from(reviewAssignment)
      .where(eq(reviewAssignment.teamId, labrador.teamId));

    expect(await visible("mokafor", "read", "ReviewAssignment", reviewAssignment)).toEqual(
      labradorAssignments.map((row) => row.id).sort(),
    );
    expect(await visible("jtanaka", "read", "ReviewAssignment", reviewAssignment)).toHaveLength(1);
  });

  it("gives a question editor no rule over assignments", async () => {
    expect(await visible("eeditor", "read", "ReviewAssignment", reviewAssignment)).toBe(
      "not permitted",
    );
  });

  it("shows a reviewer only their own assignments in SQL", async () => {
    const expected = await testDb
      .select({ id: reviewAssignment.id })
      .from(reviewAssignment)
      .where(eq(reviewAssignment.reviewerId, "lhaddad"));

    expect(await visible("lhaddad", "read", "ReviewAssignment", reviewAssignment)).toEqual(
      expected.map((row) => row.id).sort(),
    );
    expect(await visible("osorensen", "read", "ReviewAssignment", reviewAssignment)).not.toEqual(
      expected.map((row) => row.id).sort(),
    );
  });
});

describe("reviews: committee isolation", () => {
  it("shows a director every review on their own committee, unblinded", async () => {
    const expected = await reviewsBy(
      ["lhaddad", apps.aquinnLabrador],
      ["osorensen", apps.aquinnLabrador],
      ["osorensen", apps.bparkLabrador],
    );

    // Directors hold aggregate visibility, so neither read is blinded.
    expect(await visible("mokafor", "read", "Review", review)).toEqual(expected);
    expect(await visible("mokafor", "readPeerReview", "Review", review)).toEqual(expected);
  });

  it("never shows a director another committee's review of a shared applicant", async () => {
    /*
     * `aquinn` applied to both committees. Design's director reads Design's
     * review of her and must not read Labrador's — the cross-committee row,
     * on the one applicant where a join through the person would leak it.
     */
    expect(await visible("jtanaka", "read", "Review", review)).toEqual(
      await reviewsBy(["rmbeki", apps.aquinnDesign]),
    );
  });

  it("gives a question editor no rule over reviews", async () => {
    expect(await visible("eeditor", "read", "Review", review)).toBe("not permitted");
  });
});

describe("reviews: independent review, in SQL", () => {
  it("shows a reviewer their own draft and nothing of a peer's", async () => {
    // `lhaddad` has a draft on aquinn; `osorensen` has submitted on her.
    expect(await visible("lhaddad", "read", "Review", review)).toEqual(
      await reviewsBy(["lhaddad", apps.aquinnLabrador]),
    );
    expect(await visible("lhaddad", "readPeerReview", "Review", review)).toEqual([]);
  });

  it("does not unblind on a draft, however much of it is written", async () => {
    await testDb
      .update(review)
      .set({ recommendation: "yes", comments: "Nearly done." })
      .where(eq(review.reviewerId, "lhaddad"));

    expect(await visible("lhaddad", "readPeerReview", "Review", review)).toEqual([]);
  });

  it("unblinds the peer's review once the caller submits, on that application only", async () => {
    await testDb
      .update(review)
      .set({ status: "submitted", submittedAt: now })
      .where(eq(review.reviewerId, "lhaddad"));

    /*
     * `osorensen` also reviewed `bpark`, which `lhaddad` is not on. Submitting
     * on aquinn opens aquinn's reviews and nothing else of the committee's,
     * and never Design's review of the same person.
     */
    expect(await visible("lhaddad", "readPeerReview", "Review", review)).toEqual(
      await reviewsBy(["lhaddad", apps.aquinnLabrador], ["osorensen", apps.aquinnLabrador]),
    );
  });
});

describe("candidate profiles", () => {
  it("shows a director the profiles behind their committee's applications", async () => {
    expect(await visible("mokafor", "read", "CandidateProfile", candidateProfile)).toEqual(
      [profiles.aquinn, profiles.bpark].sort(),
    );
    expect(await visible("jtanaka", "read", "CandidateProfile", candidateProfile)).toEqual(
      [profiles.aquinn, profiles.cvance].sort(),
    );
  });

  it("shows a reviewer only the profiles behind their assignments", async () => {
    expect(await visible("lhaddad", "read", "CandidateProfile", candidateProfile)).toEqual([
      profiles.aquinn,
    ]);
  });

  it("gives a question editor no rule over profiles", async () => {
    expect(await visible("eeditor", "read", "CandidateProfile", candidateProfile)).toBe(
      "not permitted",
    );
  });
});

describe("revocation", () => {
  it("takes a director's reviews and profiles away on the very next request", async () => {
    expect(await visible("mokafor", "read", "Review", review)).toHaveLength(3);

    await testDb
      .update(permissionGrant)
      .set({ revokedAt: new Date(Date.now() - 1000) })
      .where(eq(permissionGrant.userId, "mokafor"));

    // Nothing is cached, so there is no window in which the old grant counts.
    expect(await visible("mokafor", "read", "Review", review)).toBe("not permitted");
    expect(await visible("mokafor", "read", "CandidateProfile", candidateProfile)).toBe(
      "not permitted",
    );
  });

  it("takes a reviewer's profile away when the assignment is cancelled", async () => {
    await testDb
      .update(reviewAssignment)
      .set({ status: "cancelled" })
      .where(eq(reviewAssignment.reviewerId, "lhaddad"));

    expect(await visible("lhaddad", "read", "CandidateProfile", candidateProfile)).toEqual([]);
  });
});
