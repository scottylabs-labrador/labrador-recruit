import { expect, test } from "@playwright/test";

import { reviewFrame } from "./reviewFrame.ts";

test("the isolated role demo follows one submission and never calls Recruit APIs", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (/\/(v1|api\/auth)\//.test(request.url())) calls.push(request.url());
  });
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/demo.html");
  const click = async (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("Create sample cycle");
  await page.getByLabel("Person", { exact: true }).selectOption({ label: "Miriam Okafor" });
  await click("Assign director");
  await page.getByLabel("Committee", { exact: true }).selectOption({ label: "Design" });
  await page.getByLabel("Person", { exact: true }).selectOption({ label: "Jun Tanaka" });
  await click("Assign director");
  await expect(
    page.getByRole("list", { name: "Committee directors" }).getByText("Jun Tanaka"),
  ).toBeVisible();
  await reviewFrame(page, "06-mobile/01-org-admin");
  await click("Switch to Miriam Okafor");
  await page.getByText("Labrador rubric", { exact: true }).click();
  await page.getByLabel("Criterion 1").fill("Collaboration");
  await page.getByLabel("Weight 1").fill("3");
  await click("Apply rubric");
  await page.getByLabel("Committee question").fill("What would you build?");
  await click("Publish this version");
  await click("Switch to Alex Quinn");
  await page.getByLabel("What would you build?").fill("A room finder.");
  await click("Submit my application");
  await click("Switch to Miriam Okafor");
  await expect(page.getByText("A room finder.")).toBeVisible();
  await reviewFrame(page, "06-mobile/02-director");
  await click("Assign reviewer");
  await click("Switch to Layla Haddad");
  await expect(page.getByText("A room finder.")).toBeVisible();
  await expect(page.getByText(/Collaboration .*weight 3/)).toBeVisible();
  await page.getByRole("radio", { name: "No", exact: true }).check();
  await page.getByRole("slider", { name: "Confidence" }).press("Home");
  await expect(page.getByRole("slider", { name: "Confidence" })).toHaveValue("1");
  await reviewFrame(page, "06-mobile/03-reviewer");
  await click("Submit review");
  await expect(page.getByText(/Your score: 4[.]25/)).toBeVisible();
  await click("Switch to Miriam Okafor");
  const rankings = page.getByRole("list", { name: "Overall rankings" });
  await expect(rankings.getByRole("listitem").nth(1)).toContainText("Alex Quinn");
  await expect(rankings.getByText(/Score 4[.]25/)).toBeVisible();
  await page.getByLabel("Decision for Alex Quinn").selectOption({ label: "Accept" });
  await reviewFrame(page, "06-mobile/04-rankings");
  await click("Save decisions");
  await expect(page.getByText(/Decisions saved/)).toBeVisible();
  await click("Student Alex Quinn");
  await expect(page.getByText("Submitted to Labrador")).toBeVisible();
  await expect(page.getByText("Your rankings")).toHaveCount(0);
  await click("Reset demo");
  await expect(page.getByText("Create sample cycle")).toBeVisible();
  expect(calls).toEqual([]);
});
