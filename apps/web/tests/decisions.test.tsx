/**
 * What a committee director sees about other committees' acceptances.
 *
 * The server decides what may be known (`apps/server/test/decisions.test.ts`).
 * These cover what the page says with it: a label in both lists, none in a
 * saved ranking, and no silence that reads as "nobody accepted them" when the
 * answer never arrived.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { setSession } from "./msw/handlers.ts";
import { server } from "./msw/server.ts";
import { renderApp } from "./render.tsx";

const TEAM = "http://localhost:3001/v1/cycles/cycle-1/teams/team-labrador";
const PAGE = "/admin/cycles/cycle-1/teams/team-labrador/applicants";

/** What the server says this caller may do with Labrador's applicants. */
function mayManage(canManageApplicants: boolean) {
  server.use(
    http.get("http://localhost:3001/v1/admin/cycles/cycle-1/openings", () =>
      HttpResponse.json([
        {
          teamId: "team-labrador",
          teamName: "Labrador",
          canManageApplicants,
          canReadApplicants: true,
        },
      ]),
    ),
  );
}

function ranked(applicationId: string, name: string, place: number) {
  return { applicationId, name, place, preference: 1, reads: 0, score: null, contributions: [] };
}

beforeEach(() => {
  setSession({
    user: {
      id: "mokafor",
      name: "Morgan Okafor",
      email: "mokafor@andrew.cmu.edu",
      role: "user",
    },
  });
  mayManage(true);
  const rows = [ranked("app-avery", "Avery Quinn", 1), ranked("app-blake", "Blake Reed", 2)];
  server.use(
    http.get(`${TEAM}/applications`, () => HttpResponse.json([])),
    http.get(`${TEAM}/rubric`, () => HttpResponse.json(null)),
    http.get("http://localhost:3001/v1/admin/cycles/cycle-1/teams/team-labrador/*", () =>
      HttpResponse.json([]),
    ),
    http.get(`${TEAM}/rankings`, () =>
      HttpResponse.json({
        editable: true,
        requiredReads: 3,
        remainingApplications: 2,
        remainingReads: 6,
        rows,
        snapshots: [{ id: "saved-1", savedAt: "2027-02-01T17:00:00.000Z", requiredReads: 3, rows }],
      }),
    ),
    http.get(`${TEAM}/decisions`, () =>
      HttpResponse.json({
        editable: true,
        canDecide: true,
        rows: [
          {
            applicationId: "app-avery",
            name: "Avery Quinn",
            outcome: "pending",
            otherOffers: ["Design", "Events"],
          },
          {
            applicationId: "app-blake",
            name: "Blake Reed",
            outcome: "waitlisted",
            otherOffers: [],
          },
        ],
      }),
    ),
  );
});

describe("an applicant another committee accepted", () => {
  it("is labelled in the rankings, and nobody else is", async () => {
    await renderApp(PAGE);

    const table = await screen.findByRole("table", { name: /committee rankings/i });
    const avery = within(table).getByRole("row", { name: /avery quinn/i });
    expect(await within(avery).findByText("Accepted by Design, Events")).toBeDefined();
    const blake = within(table).getByRole("row", { name: /blake reed/i });
    expect(within(blake).queryByText(/accepted by/i)).toBeNull();
  });

  it("is labelled in the decisions list", async () => {
    await renderApp(PAGE);
    await screen.findByText("Accepted by Design, Events");

    await userEvent.click(screen.getByText("Committee decisions"));

    const row = (await screen.findByRole("group", { name: "Decision for Avery Quinn" })).closest(
      "li",
    )!;
    expect(within(row).getByText("Accepted by Design, Events")).toBeDefined();
    // Their own outcome is still the one this committee recorded.
    expect(within(row).getByText("Pending")).toBeDefined();
  });

  it("is not labelled in a saved ranking", async () => {
    await renderApp(PAGE);
    await screen.findByText("Accepted by Design, Events");

    await userEvent.selectOptions(screen.getByLabelText("Which ranking"), "saved-1");

    expect(screen.getByRole("row", { name: /avery quinn/i })).toBeDefined();
    expect(screen.queryByText(/accepted by/i)).toBeNull();
  });

  it("is shown to the Director of ScottyLabs, with nothing to change", async () => {
    mayManage(false);
    server.use(
      http.get(`${TEAM}/rankings`, () =>
        HttpResponse.json({
          editable: false,
          requiredReads: 3,
          remainingApplications: 1,
          remainingReads: 3,
          rows: [ranked("app-avery", "Avery Quinn", 1)],
          snapshots: [],
        }),
      ),
      http.get(`${TEAM}/decisions`, () =>
        HttpResponse.json({
          editable: true,
          canDecide: false,
          rows: [
            {
              applicationId: "app-avery",
              name: "Avery Quinn",
              outcome: "offered",
              otherOffers: [],
            },
          ],
        }),
      ),
    );
    await renderApp(PAGE);
    expect(await screen.findByRole("table", { name: /committee rankings/i })).toBeDefined();
    expect(screen.getByText(/You can read everything here as the Director/)).toBeDefined();
    await userEvent.click(screen.getByText("Committee decisions"));
    expect(
      await screen.findByText(/This committee’s director makes these decisions/),
    ).toBeDefined();
    expect(screen.queryByRole("group", { name: "Decision for Avery Quinn" })).toBeNull();
    for (const name of [/save snapshot/i, /update target/i, /download csv/i, /assign reviewer/i])
      expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("says so when it could not find out", async () => {
    server.use(
      http.get(`${TEAM}/decisions`, () => HttpResponse.json({ message: "No" }, { status: 404 })),
    );
    await renderApp(PAGE);

    expect(await screen.findByText(/could not check whether other committees/i)).toBeDefined();
    expect(screen.getByRole("row", { name: /avery quinn/i })).toBeDefined();
  });
});
