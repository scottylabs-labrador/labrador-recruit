import type { Page } from "@playwright/test";

import { WEB_URL } from "./config.ts";

// Use only the local Playwright stack and its synthetic identities.
export async function reviewFrame(page: Page, frame: string) {
  if (process.env["RECRUIT_REVIEW_FRAMES"] !== "true") return;
  if (new URL(page.url()).origin !== WEB_URL)
    throw new Error("Review frames require the local test stack");
  await page.screenshot({
    path: `test-results/review-frames/${frame}.png`,
    fullPage: true,
    style: 'nav[aria-label="Main navigation"] { position: relative !important; }',
    animations: "disabled",
    caret: "hide",
  });
}
