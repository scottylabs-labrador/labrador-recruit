import { expect, test } from "@playwright/test";
import { form, formVersion, question, recruitmentOpening, team } from "@recruit/db/schema";

import { alice, db, resetDb, seedAlice, seedOpenCycle, sessionCookie } from "./db.ts";
import { reviewFrame } from "./reviewFrame.ts";

test.beforeEach(async () => {
  await resetDb();
});

test("an applicant completes, reviews, and submits two committee applications", async ({
  page,
  context,
}) => {
  const seeded = await seedOpenCycle();
  await seedAlice();
  await context.addCookies([await sessionCookie(alice.sessionToken)]);

  // Add a second real opening and its published form to the seeded cycle.
  const now = new Date();
  const [design] = await db
    .insert(team)
    .values({
      slug: "design",
      name: "Design",
      description: "Brand and product design.",
      displayOrder: 2,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: team.id });
  const [opening] = await db
    .insert(recruitmentOpening)
    .values({
      cycleId: seeded.cycleId,
      teamId: design!.id,
      status: "open",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: recruitmentOpening.id });
  const [designForm] = await db
    .insert(form)
    .values({
      cycleId: seeded.cycleId,
      teamId: design!.id,
      openingId: opening!.id,
      kind: "committee",
      title: "Design application",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: form.id });
  const [designVersion] = await db
    .insert(formVersion)
    .values({
      formId: designForm!.id,
      version: 1,
      status: "published",
      publishedAt: now,
      createdBy: "director",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: formVersion.id });
  await db.insert(question).values({
    formVersionId: designVersion!.id,
    questionKey: "why-design",
    type: "long_text",
    label: "Why Design?",
    required: true,
    position: 1,
  });

  // The shared response is saved once for both committee applications.
  await page.goto("/app/apply/common");
  await page.getByLabel(/your major/i).fill("Computer Science");
  await page.getByRole("button", { name: /save draft/i }).click();
  await expect(page.getByText(/^Saved /)).toBeVisible();
  await reviewFrame(page, "02-applicant/05-shared");

  await page.getByRole("link", { name: "Choose committees" }).click();
  const labrador = page.getByRole("article", { name: /labrador/i });
  const designCard = page.getByRole("article", { name: /design/i });
  await labrador.getByRole("button", { name: /^apply to labrador$/i }).click();
  await designCard.getByRole("button", { name: /^apply to design$/i }).click();
  await expect(page.getByText(/already applied/i)).toHaveCount(2);

  await page.goto("/app/apply/labrador");
  await page.getByLabel("Why Labrador?").fill("I want to build tools for CMU.");
  await page.getByRole("button", { name: /save draft/i }).click();
  await expect(page.getByText(/^Saved /)).toBeVisible();
  await reviewFrame(page, "02-applicant/06-labrador");

  await page.goto("/app/apply/design");
  await page.getByLabel("Why Design?").fill("I want to make products easier to use.");
  await page.getByRole("button", { name: /save draft/i }).click();
  await expect(page.getByText(/^Saved /)).toBeVisible();
  await reviewFrame(page, "02-applicant/07-design");

  // Read back the shared answer and both committee-specific answers from the API.
  await page.goto("/app/review");
  await expect(page.getByText("Computer Science")).toBeVisible();
  await expect(page.getByText("I want to build tools for CMU.")).toBeVisible();
  await expect(page.getByText("I want to make products easier to use.")).toBeVisible();
  await reviewFrame(page, "02-applicant/08-review");

  await page.getByRole("button", { name: /submit my application/i }).click();
  await expect(page.getByText(/your application has been submitted/i)).toBeVisible();
  await reviewFrame(page, "02-applicant/09-confirmation");

  await page.goto("/app/submissions");
  await expect(page.getByRole("row", { name: /labrador/i }).getByText("Submitted")).toBeVisible();
  await expect(page.getByRole("row", { name: /design/i }).getByText("Submitted")).toBeVisible();
  await reviewFrame(page, "02-applicant/10-submissions");
});
