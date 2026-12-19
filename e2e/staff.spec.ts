import { expect, test } from "@playwright/test";

import { adminUser, alice, resetDb, seedAdmin, seedAlice, sessionCookie } from "./db.ts";
import { reviewFrame } from "./reviewFrame.ts";

test("a new organization admin appoints a director who publishes a committee question", async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  await resetDb();
  await seedAdmin();
  await seedAlice();
  await context.addCookies([await sessionCookie(adminUser.sessionToken)]);
  await page.goto("/admin/setup");
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click({ timeout: 10000 });
  page.on("dialog", async (dialog) => {
    await dialog.accept();
  });
  await click("Enable organization access");
  await expect(page.getByRole("button", { name: "Enable organization access" })).toHaveCount(0);
  await page.getByLabel("Semester").selectOption("Spring");
  await page.getByLabel("Year").fill("2090");
  await expect(page.getByLabel("Maximum committees per applicant")).toHaveValue("3");
  await page.getByLabel("Maximum committees per applicant").fill("2");
  await page.locator("#cycle-opens-at").fill("2090-01-01T10:00");
  await page.locator("#cycle-closes-at").fill("2090-01-15T10:00");
  await reviewFrame(page, "03-org-admin/01-cycle");
  await click("Create draft cycle");
  await expect(page.locator("#selected-cycle")).not.toHaveValue("");
  await expect(page.getByText("Committee limit per applicant: 2")).toBeVisible();
  await page.getByLabel("Committee name").fill("Design");
  await page.locator("#team-slug").fill("design");
  await click("Add committee");
  await page.getByRole("checkbox", { name: "Design", exact: true }).check();
  await reviewFrame(page, "03-org-admin/02-openings");
  await click("Add selected committees");
  await page.locator("#director-team").selectOption({ label: "Design" });
  await page.locator("#director-id").fill(alice.id);
  await click("Find person");
  await page.getByRole("radio", { name: "Alice (alice)" }).check();
  await reviewFrame(page, "03-org-admin/03-appoint");
  await click("Assign director");
  await expect(page.getByText("Alice (alice)", { exact: true })).toBeVisible();
  await expect(page.getByText(/Director access granted to alice/)).toBeVisible();
  await reviewFrame(page, "03-org-admin/04-assigned");
  await page.goto("/admin");
  await page.getByRole("link", { name: /Spring 2090/ }).click();
  await expect(page.getByRole("button", { name: "Create form", exact: true })).toHaveCount(0);
  await click("Design rubric");
  await click("Create rubric");
  await page.getByLabel("Criterion 1").fill("Visual communication");
  await click("Publish rubric");
  await expect(page.getByText("Visual communication", { exact: true })).toBeVisible();
  await reviewFrame(page, "03-org-admin/05-rubric");
  await click("Create shared form");
  await expect(page.getByRole("region", { name: /add a question/i })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit Why would you like to join ScottyLabs?" }),
  ).toBeVisible();
  await reviewFrame(page, "03-org-admin/06-shared-form");
  await context.clearCookies();
  await context.addCookies([await sessionCookie(alice.sessionToken)]);
  await page.goto("/admin");
  await page.getByRole("link", { name: /Spring 2090/ }).click();
  await click("Design rubric");
  await click("Edit rubric");
  await page.getByLabel("Criterion 1").fill("Clarity");
  await reviewFrame(page, "04-director/01-edit-rubric");
  await click("Publish rubric");
  await expect(page.getByText("Clarity", { exact: true })).toBeVisible();
  await reviewFrame(page, "04-director/02-published-rubric");
  await click("Create form");
  await page
    .getByRole("region", { name: /add a question/i })
    .getByRole("button", { name: /short answer/i })
    .click();
  await click("Edit Untitled question");
  const settings = page.getByRole("region", { name: /question settings/i });
  await settings.getByLabel(/question text/i).fill("What would you design?");
  await reviewFrame(page, "04-director/03-edit-question");
  await settings.getByRole("button", { name: /save question/i }).click();
  await expect(page.getByRole("button", { name: "Edit What would you design?" })).toBeVisible();
  await click("Publish this version");
  await click("Yes, publish it");
  await expect(page.getByText(/Published. Applicants now see this version/)).toBeVisible();
  await reviewFrame(page, "04-director/04-published-form");
});
