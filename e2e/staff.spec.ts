import { expect, test } from "@playwright/test";

import { adminUser, alice, resetDb, seedAdmin, seedAlice, sessionCookie } from "./db.ts";

test("a new organization admin appoints a director who publishes a team question", async ({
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
  await page.getByLabel("Cycle name").fill("Spring recruitment");
  await page.locator("#cycle-slug").fill("spring-recruitment");
  await page.locator("#cycle-opens-at").fill("2090-01-01T10:00");
  await page.locator("#cycle-closes-at").fill("2090-01-15T10:00");
  await click("Create draft cycle");
  await expect(page.locator("#selected-cycle")).not.toHaveValue("");
  await page.getByLabel("Team name").fill("Design");
  await page.locator("#team-slug").fill("design");
  await click("Add team");
  await page.locator("#opening-team").selectOption({ label: "Design" });
  await click("Add draft opening");
  await page.locator("#director-team").selectOption({ label: "Design" });
  await page.locator("#director-id").fill(alice.id);
  await click("Find person");
  await page.getByRole("radio", { name: "Alice (alice)" }).check();
  await click("Assign director");
  await expect(page.getByText("Alice (alice)", { exact: true })).toBeVisible();
  await expect(page.getByText(/Director access granted to alice/)).toBeVisible();
  await page.goto("/admin");
  await page.getByRole("link", { name: /Spring recruitment/ }).click();
  await expect(page.getByRole("button", { name: "Create form", exact: true })).toHaveCount(0);
  await click("Design rubric");
  await click("Create rubric");
  await page.getByLabel("Criterion 1").fill("Visual communication");
  await click("Publish rubric");
  await expect(page.getByText("Visual communication", { exact: true })).toBeVisible();
  await click("Create shared form");
  await expect(page.getByRole("region", { name: /add a question/i })).toBeVisible();
  await context.clearCookies();
  await context.addCookies([await sessionCookie(alice.sessionToken)]);
  await page.goto("/admin");
  await page.getByRole("link", { name: /Spring recruitment/ }).click();
  await click("Design rubric");
  await click("Edit rubric");
  await page.getByLabel("Criterion 1").fill("Clarity");
  await click("Publish rubric");
  await expect(page.getByText("Clarity", { exact: true })).toBeVisible();
  await click("Create form");
  await page
    .getByRole("region", { name: /add a question/i })
    .getByRole("button", { name: /short answer/i })
    .click();
  await click("Edit Untitled question");
  const settings = page.getByRole("region", { name: /question settings/i });
  await settings.getByLabel(/question text/i).fill("What would you design?");
  await settings.getByRole("button", { name: /save question/i }).click();
  await expect(page.getByRole("button", { name: "Edit What would you design?" })).toBeVisible();
  await click("Publish this version");
  await click("Yes, publish it");
  await expect(page.getByText(/Published. Applicants now see this version/)).toBeVisible();
});
