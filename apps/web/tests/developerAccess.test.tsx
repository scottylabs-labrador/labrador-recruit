/**
 * Developer access, as the people involved see it (ADR 0013).
 *
 * Who may do what is the server's (`apps/server/test/roles.test.ts`). These
 * cover what each page offers: the Director adds and removes with an end date,
 * another administrator only sees the list, and a developer can hand it back.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { suggestedEnd } from "../src/components/DeveloperAccess.tsx";
import { setAvailableSurfaces, setSession } from "./msw/handlers.ts";
import { server } from "./msw/server.ts";
import { renderApp } from "./render.tsx";

const SPRING = { id: "cycle-spring", slug: "spring-2027", name: "Spring 2027", status: "open" };
const DEV = {
  grantId: "grant-1",
  andrewId: "sampledev",
  name: "Sample Dev",
  expiresAt: "2027-06-01T03:59:00.000Z",
  grantedBy: "Dana Director",
};
let sent: { url: string; body: unknown }[] = [];

function signInAs(extra: { scottyLabsDirector?: boolean; developerUntil?: string }) {
  setAvailableSurfaces({
    applicant: true,
    staff: true,
    adminSetup: true,
    canAssignDirectors: extra.developerUntil === undefined,
    staffCycles: [],
    ...extra,
  });
}

beforeEach(() => {
  sent = [];
  setSession({ user: { id: "lead", name: "Lead", email: "l@andrew.cmu.edu", role: "user" } });
  const record = async (request: Request) => {
    const text = await request.text();
    sent.push({ url: new URL(request.url).pathname, body: text ? JSON.parse(text) : null });
  };
  server.use(
    http.get("*/v1/admin/cycles", () => HttpResponse.json([SPRING])),
    http.get("*/v1/admin/cycles/:id/openings", () =>
      HttpResponse.json([{ openingId: "o", teamId: "team-lab", teamName: "Labrador" }]),
    ),
    http.get("*/v1/admin/teams", () => HttpResponse.json([])),
    http.get("*/v1/admin/leadership", () => HttpResponse.json([])),
    http.get("*/v1/admin/director-defaults", () => HttpResponse.json([])),
    http.get("*/v1/admin/scottylabs-director", () => HttpResponse.json({ andrewId: "lead" })),
    http.get("*/v1/grants/developers", () => HttpResponse.json([DEV])),
    http.post("*/v1/grants/developers", async ({ request }) => {
      await record(request);
      return HttpResponse.json({ grantId: "grant-2", role: "developer" }, { status: 201 });
    }),
    http.post("*/v1/grants", async ({ request }) => {
      await record(request);
      return HttpResponse.json({ grantId: "g", role: "committee_director" }, { status: 201 });
    }),
    http.delete("*/v1/grants/developers/:id", async ({ request }) => {
      await record(request);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete("*/v1/me/developer-access", async ({ request }) => {
      await record(request);
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

describe("the Director of ScottyLabs", () => {
  it("adds a developer with an end date already filled in", async () => {
    signInAs({ scottyLabsDirector: true });
    await renderApp("/admin/setup");
    const panel = (await screen.findByRole("heading", { name: "Developer access" })).closest(
      "section",
    )!;
    expect(
      await within(panel).findByText("Sample Dev (sampledev)", { selector: "strong" }),
    ).toBeDefined();

    await userEvent.type(within(panel).getByLabelText("Andrew ID"), "newdev");
    const last = within(panel).getByLabelText<HTMLInputElement>("Last day").value;
    await userEvent.click(within(panel).getByRole("button", { name: "Add developer" }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.url).toBe("/v1/grants/developers");
    expect(sent[0]!.body).toEqual({
      andrewId: "newdev",
      expiresAt: new Date(`${last}T23:59:00`).toISOString(),
    });
  });

  it("ends access only after confirming", async () => {
    signInAs({ scottyLabsDirector: true });
    await renderApp("/admin/setup");
    await userEvent.click(await screen.findByRole("button", { name: "End access for sampledev" }));
    expect(sent).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Yes, end it now" }));
    await waitFor(() =>
      expect(sent).toEqual([{ url: "/v1/grants/developers/grant-1", body: null }]),
    );
  });

  it("gives emergency access to one committee for a set number of days", async () => {
    signInAs({ scottyLabsDirector: true });
    await renderApp("/admin/setup");
    await userEvent.click(await screen.findByText("Emergency access to one committee"));
    await userEvent.selectOptions(screen.getByLabelText("Developer"), "sampledev");
    const form = screen.getByLabelText("Developer").closest("form")!;
    await userEvent.selectOptions(within(form).getByLabelText("Cycle"), SPRING.id);
    await waitFor(() =>
      expect(within(form).getByLabelText<HTMLSelectElement>("Committee").disabled).toBe(false),
    );
    await userEvent.selectOptions(within(form).getByLabelText("Committee"), "team-lab");
    await userEvent.selectOptions(within(form).getByLabelText("How long"), "72");
    await userEvent.click(within(form).getByRole("button", { name: "Give emergency access" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      url: "/v1/grants",
      body: {
        userId: "sampledev",
        role: "committee_director",
        teamId: "team-lab",
        cycleId: SPRING.id,
        expiresInHours: 72,
      },
    });
  });
});

describe("everyone else", () => {
  it("shows another administrator the list and no controls", async () => {
    signInAs({});
    await renderApp("/admin/setup");
    expect(await screen.findByText(/Sample Dev \(sampledev\)/)).toBeDefined();
    expect(screen.queryByRole("button", { name: /End access/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add developer" })).toBeNull();
    expect(screen.getByText(/Only the Director of ScottyLabs can add or remove/)).toBeDefined();
  });

  it("tells a developer when it ends, and lets them give it up", async () => {
    signInAs({ developerUntil: DEV.expiresAt });
    await renderApp("/admin");
    const notice = await screen.findByRole("region", { name: "Your developer access" });
    expect(within(notice).getByText(/You have developer access until/)).toBeDefined();
    await userEvent.click(within(notice).getByRole("button", { name: "Give up access" }));
    expect(sent).toEqual([]);
    await userEvent.click(within(notice).getByRole("button", { name: "Yes, end my access" }));
    await waitFor(() => expect(sent).toEqual([{ url: "/v1/me/developer-access", body: null }]));
  });
});

describe("the suggested end date", () => {
  it.each([
    ["2026-12-23", "2027-05-31"],
    ["2027-01-20", "2027-05-31"],
    ["2027-05-20", "2027-11-18"],
    ["2027-08-25", "2027-12-31"],
  ])("from %s is %s, the end of the semester or the six-month limit", (today, end) => {
    expect(suggestedEnd(new Date(`${today}T12:00:00`))).toBe(end);
  });
});
