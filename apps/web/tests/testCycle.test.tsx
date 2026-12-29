/**
 * The test cycle's page and banner (ADR 0014).
 *
 * What the server allows is covered in `apps/server/test/sandbox.test.ts`. These
 * cover what a developer sees: that a role takes them to that role's pages, that
 * a banner says so everywhere, and that nothing is thrown away in one click.
 */
import type { components } from "@recruit/server/build/swagger";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { jumps } from "../src/components/TestCycle.tsx";
import { setAvailableSurfaces, setSession } from "./msw/handlers.ts";
import { server } from "./msw/server.ts";
import { renderApp } from "./render.tsx";

type State = components["schemas"]["SandboxState"];
type View = NonNullable<State["view"]>;

const LAB = { id: "team-lab", name: "Labrador (test)" };
const DESIGN = { id: "team-design", name: "Design (test)" };
const CYCLE: NonNullable<State["cycle"]> = {
  id: "cycle-test",
  name: "Test cycle",
  status: "open",
  timeZone: "America/New_York",
  now: "2027-01-10T17:00:00.000Z",
  dateChanged: false,
  opensAt: "2027-01-03T17:00:00.000Z",
  closesAt: "2027-01-24T17:00:00.000Z",
  reviewClosesAt: "2027-02-07T17:00:00.000Z",
  teams: [LAB, DESIGN],
};

let state: State;
let sent: { method: string; path: string; body: unknown }[];

/** `/me` follows the view, as the server's does. */
function publish() {
  const { cycle, view } = state;
  const staff = view?.role !== "applicant";
  setAvailableSurfaces({
    applicant: true,
    staff,
    adminSetup: view === null,
    developerUntil: "2027-06-01T03:59:00.000Z",
    staffCycles: cycle && staff ? [{ id: cycle.id, name: cycle.name }] : [],
    ...(cycle
      ? {
          testCycle: {
            id: cycle.id,
            now: cycle.now,
            timeZone: cycle.timeZone,
            view: view
              ? {
                  role: view.role,
                  teamName: cycle.teams.find((team) => team.id === view.teamId)?.name ?? null,
                }
              : null,
          },
        }
      : {}),
  });
}

function start(cycle: State["cycle"], view: View | null = null) {
  state = { cycle, view };
  publish();
}

beforeEach(() => {
  sent = [];
  setSession({ user: { id: "dev", name: "Dev", email: "d@andrew.cmu.edu", role: "user" } });
  const record = async (request: Request) => {
    const text = await request.text();
    const body = text ? JSON.parse(text) : null;
    sent.push({ method: request.method, path: new URL(request.url).pathname, body });
    return body;
  };
  server.use(
    http.get("*/v1/sandbox", () => HttpResponse.json(state)),
    http.post("*/v1/sandbox/reset", async ({ request }) => {
      await record(request);
      start(CYCLE);
      return HttpResponse.json(state);
    }),
    http.put("*/v1/sandbox/date", async ({ request }) => {
      const { date } = await record(request);
      start({ ...CYCLE, now: date ?? CYCLE.now, dateChanged: date !== null }, state.view);
      return HttpResponse.json(state);
    }),
    http.put("*/v1/sandbox/view", async ({ request }) => {
      const body = await record(request);
      start(state.cycle, { role: body.role, teamId: body.teamId ?? null });
      return HttpResponse.json(state);
    }),
    http.delete("*/v1/sandbox/view", async ({ request }) => {
      await record(request);
      start(state.cycle);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete("*/v1/sandbox", async ({ request }) => {
      await record(request);
      start(null);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get("*/v1/cycles/:id/review/assignments", () => HttpResponse.json([])),
    http.get("*/v1/admin/cycles/:id/openings", () => HttpResponse.json([])),
    http.get("*/v1/cycles/:id/forms", () => HttpResponse.json([])),
  );
});

const banner = () => screen.findByRole("complementary", { name: "Test cycle" });

describe("making the test cycle", () => {
  it("offers it when there is none, starting where the developer chooses", async () => {
    start(null);
    await renderApp("/admin/test-cycle");
    expect(await screen.findByRole("heading", { name: "Make the test cycle" })).toBeDefined();
    expect(screen.queryByRole("heading", { name: "Change the date" })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: /During reviews/ }));
    await userEvent.click(screen.getByRole("button", { name: "Make the test cycle" }));
    expect(await screen.findByRole("heading", { name: "Change the date" })).toBeDefined();
    expect(sent).toEqual([
      { method: "POST", path: "/v1/sandbox/reset", body: { stage: "reviewing" } },
    ]);
  });

  it("asks before throwing the current one away", async () => {
    start(CYCLE);
    await renderApp("/admin/test-cycle");
    await userEvent.click(await screen.findByRole("button", { name: "Start over…" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete the test cycle…" }));
    expect(sent).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    expect(await screen.findByRole("heading", { name: "Make the test cycle" })).toBeDefined();
    expect(sent).toEqual([{ method: "DELETE", path: "/v1/sandbox", body: null }]);
  });

  it("explains itself to somebody without developer access", async () => {
    setAvailableSurfaces({ applicant: true, staff: false, adminSetup: false, staffCycles: [] });
    server.use(
      http.get("*/v1/sandbox", () =>
        HttpResponse.json({ name: "NotFound", message: "Not Found" }, { status: 404 }),
      ),
    );
    await renderApp("/admin/test-cycle");
    expect((await screen.findByRole("alert")).textContent).toContain("developer access");
    expect(screen.queryByRole("button", { name: /test cycle/i })).toBeNull();
  });
});

describe("seeing it as a role", () => {
  it("goes to the applicant pages, without naming a committee", async () => {
    start(CYCLE);
    const { router } = await renderApp("/admin/test-cycle");
    await userEvent.click(await screen.findByRole("button", { name: "See it as an applicant" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/recruit"));
    expect(sent[0]!.body).toEqual({ role: "applicant" });
    expect((await banner()).textContent).toContain("You’re seeing the test cycle as an applicant.");
    // The navigation is an applicant's too.
    expect(screen.queryByRole("link", { name: "Staff workspace" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Admin setup" })).toBeNull();
  });

  it.each([
    ["Reviewer", "reviewer", "/review"],
    ["Committee director", "committee_director", "/admin/cycles/cycle-test/forms"],
    ["Question editor", "question_editor", "/admin/cycles/cycle-test/forms"],
  ] as const)("goes to the %s’s pages for the chosen committee", async (label, role, path) => {
    start(CYCLE);
    const { router } = await renderApp("/admin/test-cycle");
    await userEvent.click(await screen.findByRole("radio", { name: new RegExp(`^${label}`) }));
    await userEvent.selectOptions(screen.getByLabelText("Committee"), DESIGN.name);
    await userEvent.click(
      screen.getByRole("button", { name: `See it as a ${label.toLowerCase()}` }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(path));
    expect(sent[0]!.body).toEqual({ role, teamId: DESIGN.id });
    expect((await banner()).textContent).toContain(`${label.toLowerCase()} for Design (test).`);
  });

  it("can be stopped from any page, which brings their own access back", async () => {
    start(CYCLE, { role: "applicant", teamId: null });
    const { router } = await renderApp("/recruit");
    await userEvent.click(within(await banner()).getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/test-cycle"));
    expect(await screen.findByRole("link", { name: "Admin setup" })).toBeDefined();
    expect(screen.queryByRole("complementary", { name: "Test cycle" })).toBeNull();
    expect(sent).toEqual([{ method: "DELETE", path: "/v1/sandbox/view", body: null }]);
  });

  it("shows no banner to anybody who is being themselves", async () => {
    start(CYCLE);
    await renderApp("/recruit");
    expect(await screen.findByRole("link", { name: "Admin setup" })).toBeDefined();
    expect(screen.queryByRole("complementary", { name: "Test cycle" })).toBeNull();
  });
});

describe("the date", () => {
  it("jumps to a day that matters and back to today", async () => {
    start(CYCLE);
    await renderApp("/admin/test-cycle");
    expect(await screen.findByText(/the same as the real date/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Back to today" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Just after it closes/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Back to today" }));
    expect(await screen.findByText(/the same as the real date/)).toBeDefined();
    expect(sent.map((request) => request.body)).toEqual([
      { date: "2027-01-24T18:00:00.000Z" },
      { date: null },
    ]);
  });

  it("offers its days in the order they happen, and skips a date nobody set", () => {
    const all = jumps(CYCLE);
    expect(all).toHaveLength(6);
    const times = all.map(({ date }) => date.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(jumps({ ...CYCLE, reviewClosesAt: null }).map(({ name }) => name)).toEqual([
      "The day before it opens",
      "Just after it opens",
      "An hour before it closes",
      "Just after it closes",
    ]);
  });
});
