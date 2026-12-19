import { expect, test } from "@playwright/test";
import {
  application,
  candidateProfile,
  permissionGrant,
  recruitmentCycle,
  review,
  reviewAssignment,
  reviewScore,
  rubric,
  rubricCriterion,
} from "@recruit/db/schema";
import { eq } from "drizzle-orm";

import { alice, db, resetDb, seedAlice, seedOpenCycle, seedUser, sessionCookie } from "./db.ts";
import { reviewFrame } from "./reviewFrame.ts";

const reviewer = {
  id: "reviewer",
  name: "Reviewer",
  email: "reviewer@andrew.cmu.edu",
  accountId: "reviewer-sub",
  sessionToken: "reviewer-session",
};

const peerReviewer = {
  id: "peer-reviewer",
  name: "Peer Reviewer",
  email: "peer-reviewer@andrew.cmu.edu",
  accountId: "peer-reviewer-sub",
  sessionToken: "peer-reviewer-session",
};

test.beforeEach(async () => {
  await resetDb();
});

test("a reviewer completes an assigned review and sees peer feedback only after submitting", async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  const seeded = await seedOpenCycle();
  await seedAlice();
  await context.addCookies([await sessionCookie(alice.sessionToken)]);

  // Submit one real applicant record through the same forms students use.
  await page.goto("/app/committees");
  await page
    .getByRole("article", { name: /labrador/i })
    .getByRole("button", { name: /^apply to labrador$/i })
    .click();
  await expect(page.getByText(/already applied/i)).toBeVisible();

  await page.goto("/app/apply/common");
  await page.getByLabel(/your major/i).fill("Computer Science");
  await page.getByRole("button", { name: /save draft/i }).click();
  await expect(page.getByText(/^Saved /)).toBeVisible();

  await page.goto("/app/apply/labrador");
  await page.getByLabel(/why labrador/i).fill("Because of the people.");
  await page.getByRole("button", { name: /save draft/i }).click();
  await expect(page.getByText(/^Saved /)).toBeVisible();

  await page.goto("/app/review");
  await page.getByRole("button", { name: /submit my application/i }).click();
  await expect(page.getByText(/your application has been submitted/i)).toBeVisible();

  await seedUser(reviewer);
  await seedUser(peerReviewer);
  const [applicationRow] = await db
    .select({ id: application.id, teamId: application.teamId })
    .from(application)
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .where(eq(candidateProfile.userId, alice.id));
  expect(applicationRow).toBeDefined();

  const now = new Date();
  const [rubricRow] = await db
    .insert(rubric)
    .values({
      openingId: seeded.openingId,
      teamId: applicationRow!.teamId,
      version: 1,
      status: "active",
      createdBy: "director",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: rubric.id });
  const [criterion] = await db
    .insert(rubricCriterion)
    .values({
      rubricId: rubricRow!.id,
      name: "Problem solving",
      description: "Reasoning and approach",
      minimumScore: 1,
      maximumScore: 5,
      weight: "1.000",
      position: 1,
    })
    .returning({ id: rubricCriterion.id });

  const [ownAssignment] = await db
    .insert(reviewAssignment)
    .values({
      applicationId: applicationRow!.id,
      teamId: applicationRow!.teamId,
      reviewerId: reviewer.id,
      assignedBy: "director",
      assignedAt: now,
      dueAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    })
    .returning({ id: reviewAssignment.id });
  const [peerAssignment] = await db
    .insert(reviewAssignment)
    .values({
      applicationId: applicationRow!.id,
      teamId: applicationRow!.teamId,
      reviewerId: peerReviewer.id,
      assignedBy: "director",
      assignedAt: now,
      dueAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    })
    .returning({ id: reviewAssignment.id });

  const [peerReview] = await db
    .insert(review)
    .values({
      assignmentId: peerAssignment!.id,
      applicationId: applicationRow!.id,
      reviewerId: peerReviewer.id,
      teamId: applicationRow!.teamId,
      rubricId: rubricRow!.id,
      status: "submitted",
      recommendation: "yes",
      confidence: "high",
      comments: "Private peer assessment.",
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: review.id });
  await db.insert(reviewScore).values({
    reviewId: peerReview!.id,
    rubricId: rubricRow!.id,
    criterionId: criterion!.id,
    score: 4,
  });

  await db.insert(permissionGrant).values({
    userId: reviewer.id,
    role: "reviewer",
    scope: "team",
    teamId: applicationRow!.teamId,
    cycleId: seeded.cycleId,
    grantedBy: "director",
    createdAt: now,
    expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
  });
  await db
    .update(recruitmentCycle)
    .set({
      status: "reviewing",
      reviewOpensAt: new Date(now.getTime() - 60_000),
      reviewClosesAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    })
    .where(eq(recruitmentCycle.id, seeded.cycleId));

  // Switch the browser from the applicant to the assigned staff reviewer.
  await context.addCookies([await sessionCookie(reviewer.sessionToken)]);
  await page.goto(`/review?cycleId=${seeded.cycleId}`);
  const assignmentLink = page.getByRole("link", { name: /labrador application/i });
  await expect(assignmentLink).toBeVisible();
  await reviewFrame(page, "05-reviewer/01-queue");
  await expect(assignmentLink).toHaveAttribute(
    "href",
    `/review/${ownAssignment!.id}?cycleId=${seeded.cycleId}`,
  );
  await assignmentLink.click();

  await expect(page.getByText("Because of the people.")).toBeVisible();
  await reviewFrame(page, "05-reviewer/02-unscored");
  await expect(page.getByRole("heading", { name: "Submitted peer reviews" })).toHaveCount(0);

  const scale = page.getByRole("slider", { name: "Score Problem solving" });
  await scale.press("End");
  await scale.press("ArrowLeft");
  await expect(scale).toHaveValue("4");
  await page.getByRole("radio", { name: "Yes", exact: true }).check();
  await page.getByRole("slider", { name: "Confidence" }).press("End");
  await page.getByLabel("Reviewer comments").fill("My independent assessment.");
  await expect(page.getByText("Draft saved")).toBeVisible({ timeout: 10_000 });
  await reviewFrame(page, "05-reviewer/03-draft");
  await expect(page.getByRole("heading", { name: "Submitted peer reviews" })).toHaveCount(0);

  await page.getByRole("button", { name: "Submit review" }).click();
  await expect(page.getByRole("heading", { name: "Submitted peer reviews" })).toHaveCount(0);
  await expect(page.getByText("Your review has been saved and submitted.")).toBeVisible();
  await expect(page.getByText("Private peer assessment.")).toHaveCount(0);
  await reviewFrame(page, "05-reviewer/04-submitted");
  await expect(page.getByLabel("Reviewer comments")).toHaveValue("My independent assessment.");
  await page.getByRole("button", { name: "Edit review" }).click();
  await page.getByLabel("Reviewer comments").fill("Updated review.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: "Edit review" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Reviewer comments")).toHaveValue("Updated review.");
  await page.goto(`/review?cycleId=${seeded.cycleId}`);
  await expect(page.getByText("Score 4.00", { exact: true })).toBeVisible();
  await reviewFrame(page, "05-reviewer/05-score");

  // A committee director sees both submitted assessments, not just the current reviewer's score.
  const director = {
    id: "lab-director",
    name: "Labrador Director",
    email: "lab-director@andrew.cmu.edu",
    accountId: "lab-director-sub",
    sessionToken: "lab-director-session",
  };
  await seedUser(director);
  await db.insert(permissionGrant).values({
    userId: director.id,
    role: "committee_director",
    scope: "team",
    teamId: seeded.teamId,
    cycleId: seeded.cycleId,
    grantedBy: "director",
    createdAt: now,
  });
  await context.clearCookies();
  await context.addCookies([await sessionCookie(director.sessionToken)]);
  await page.goto(`/admin/cycles/${seeded.cycleId}/teams/${seeded.teamId}/applicants`);
  const rankings = page.getByRole("region", { name: "Overall rankings" });
  const target = rankings.getByLabel("Required reads per application");
  await expect(target).toHaveValue("3");
  await expect(rankings.getByText("Score 75.00", { exact: true })).toBeVisible();
  await expect(rankings.getByRole("cell", { name: /2 \/ 3/ })).toBeVisible();
  await reviewFrame(page, "04-director/05-rankings");

  await rankings.getByRole("button", { name: "Save snapshot" }).click();
  const views = rankings.getByLabel("Ranking view");
  await expect(views.locator("option")).toHaveCount(2);
  await target.fill("2");
  await rankings.getByRole("button", { name: "Update target" }).click();
  await expect(rankings.getByRole("cell", { name: "2 / 2" })).toBeVisible();
  await expect(rankings.locator("dd").filter({ hasText: /^0$/ })).toHaveCount(2);
  // Reload to verify both the target and the earlier immutable view survived the session.
  await page.reload();
  await expect(target).toHaveValue("2");
  await views.selectOption({ index: 1 });
  await expect(rankings.getByText(/Saved with a target of 3 reads/)).toBeVisible();
  await expect(rankings.getByRole("cell", { name: /2 \/ 3/ })).toBeVisible();
  await reviewFrame(page, "04-director/06-saved");
});
