import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GUIDES, guideFor } from "../src/lib/guides.ts";
import { setAvailableSurfaces, setSession } from "./msw/handlers.ts";
import { renderApp } from "./render.tsx";

const NOBODY = { staff: false, adminSetup: false, canAssignDirectors: false };

describe("help", () => {
  it("has a guide for each of the five roles, open to somebody who has not signed in", async () => {
    setSession(null);
    await renderApp("/help");

    expect(await screen.findByRole("heading", { level: 1, name: "Help" })).toBeDefined();
    const main = within(screen.getByRole("main"));
    for (const name of [
      "Applicant",
      "Reviewer",
      "Committee director",
      "Director of ScottyLabs",
      "Developer",
    ])
      expect(main.getByRole("link", { name: new RegExp(`^${name}`) })).toBeDefined();
    expect(main.queryByText("For you")).toBeNull();
  });

  it("puts your own guide first once you have signed in", async () => {
    setSession({
      user: { id: "lhaddad", name: "Layla", email: "lhaddad@andrew.cmu.edu", role: "user" },
    });
    setAvailableSurfaces({
      applicant: true,
      staff: true,
      reviewerOnly: true,
      adminSetup: false,
      staffCycles: [],
    });
    await renderApp("/help");

    const badge = await screen.findByText("For you");
    const first = within(screen.getByRole("main")).getAllByRole("listitem")[0]!;
    expect(first.contains(badge)).toBe(true);
    expect(first.textContent).toMatch(/^Reviewer/);
  });

  it.each(GUIDES.map((guide) => [guide.slug, guide] as const))(
    "shows the %s guide with its steps and questions",
    async (slug, guide) => {
      setSession(null);
      const { router } = await renderApp(`/help/${slug}`);

      expect(await screen.findByRole("heading", { level: 1 })).toBeDefined();
      for (const step of guide.steps)
        expect(screen.getByRole("heading", { name: step.title })).toBeDefined();
      for (const entry of guide.faq) expect(screen.getByText(entry.question)).toBeDefined();
      // Every place it sends somebody is a page that exists.
      for (const step of guide.steps)
        if (step.link) expect(Object.keys(router.routesByPath)).toContain(step.link.to);
    },
  );

  it("says so when there is no such guide", async () => {
    setSession(null);
    await renderApp("/help/astronaut");
    expect(await screen.findByText("We don’t have that guide")).toBeDefined();
  });
});

describe("guideFor", () => {
  it.each([
    ["applicant", NOBODY],
    ["reviewer", { ...NOBODY, staff: true, reviewerOnly: true }],
    ["reviewer", { ...NOBODY, boardReviewer: true }],
    ["committee-director", { ...NOBODY, staff: true }],
    ["developer", { ...NOBODY, staff: true, developerUntil: "2027-05-31T00:00:00.000Z" }],
    ["director-of-scottylabs", { ...NOBODY, staff: true, canAssignDirectors: true }],
    [
      "director-of-scottylabs",
      { ...NOBODY, staff: true, scottyLabsDirector: true, developerUntil: "2027-05-31T00:00:00Z" },
    ],
  ])("suggests the %s guide", (slug, me) => {
    expect(guideFor(me)).toBe(slug);
  });
});
