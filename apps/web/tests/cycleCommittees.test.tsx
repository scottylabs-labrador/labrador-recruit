import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { setAvailableSurfaces, setSession } from "./msw/handlers.ts";
import { server } from "./msw/server.ts";
import { renderApp } from "./render.tsx";

const PAGE = "/admin/cycles/cycle-1/forms";
const form = (id: string, kind: string, openingId: string | null, title: string) => ({
  formId: id,
  kind,
  openingId,
  title,
});
const opening = (team: string, more: object = {}) => ({
  openingId: `opening-${team.toLowerCase()}`,
  teamId: `team-${team.toLowerCase()}`,
  teamSlug: team.toLowerCase(),
  teamName: team,
  status: "draft",
  canCreateForm: true,
  canManageRubric: true,
  canReadApplicants: true,
  canManageApplicants: true,
  ...more,
});

function respond(forms: object[], openings: object[] | null) {
  server.use(
    http.get("*/v1/cycles/cycle-1/forms", () => HttpResponse.json(forms)),
    http.get("*/v1/admin/cycles/cycle-1/openings", () =>
      openings === null
        ? HttpResponse.json({ name: "NotFound", message: "Not found" }, { status: 404 })
        : HttpResponse.json(openings),
    ),
  );
}

function signIn(adminSetup: boolean) {
  setSession({
    user: { id: "mokafor", name: "Morgan", email: "mokafor@andrew.cmu.edu", role: "user" },
  });
  setAvailableSurfaces({
    applicant: true,
    staff: true,
    adminSetup,
    staffCycles: [{ id: "cycle-1", name: "Spring 2027" }],
  });
}

beforeEach(() => signIn(false));

describe("a cycle's committees", () => {
  it("puts a committee's questions, rubric and applications together, in that order", async () => {
    respond(
      [form("form-lab", "committee", "opening-labrador", "Labrador application")],
      [
        opening("Labrador"),
        opening("Design", { canManageRubric: false, canReadApplicants: false }),
      ],
    );
    await renderApp(PAGE);

    expect(await screen.findByRole("heading", { level: 1, name: "Spring 2027" })).toBeDefined();
    const card = within(await screen.findByRole("region", { name: "Labrador" }));
    const text = card.getByRole("heading", { name: "Labrador" }).closest("section")!.textContent!;
    const order = ["Questions", "Labrador rubric", "Applications"].map((word) =>
      text.indexOf(word),
    );
    expect(order.every((position) => position > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(card.getByRole("link", { name: "Edit questions" }).getAttribute("href")).toBe(
      "/admin/forms/form-lab",
    );
    expect(card.getByRole("link", { name: "Open applications" }).getAttribute("href")).toBe(
      "/admin/cycles/cycle-1/teams/team-labrador/applicants",
    );

    // Design has no questions yet, and this person may not see its rubric or applications.
    const design = within(screen.getByRole("region", { name: "Design" }));
    expect(design.getByRole("button", { name: "Write questions" })).toBeDefined();
    expect(design.queryByRole("button", { name: /rubric/i })).toBeNull();
    expect(design.queryByRole("link", { name: "Open applications" })).toBeNull();
  });

  it("offers to write shared questions only to somebody who can set up the cycle", async () => {
    respond([], [opening("Labrador")]);
    await renderApp(PAGE);
    await screen.findByRole("region", { name: "Labrador" });
    expect(screen.queryByRole("button", { name: "Write shared questions" })).toBeNull();
  });

  it("offers it to that person", async () => {
    signIn(true);
    respond([], [opening("Labrador")]);
    await renderApp(PAGE);
    expect(await screen.findByRole("button", { name: "Write shared questions" })).toBeDefined();
  });

  it("still shows a question editor the form they were given", async () => {
    respond([form("form-lab", "committee", "opening-labrador", "Labrador application")], null);
    await renderApp(PAGE);

    const card = within(await screen.findByRole("region", { name: "Labrador application" }));
    expect(card.getByRole("link", { name: "Edit questions" })).toBeDefined();
    expect(screen.queryByText("Nothing here yet")).toBeNull();
  });

  it("says who to ask when there is nothing to do", async () => {
    respond([], []);
    await renderApp(PAGE);
    expect(await screen.findByText(/Ask the Director of ScottyLabs to add you/)).toBeDefined();
  });
});
