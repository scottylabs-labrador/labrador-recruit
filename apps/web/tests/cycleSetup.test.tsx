import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { cycleSlug, freeCycleName } from "../src/lib/cycleName.ts";
import { setAvailableSurfaces, setSession } from "./msw/handlers.ts";
import { server } from "./msw/server.ts";
import { renderApp } from "./render.tsx";

const SPRING = { id: "cycle-spring", slug: "spring-2027", name: "Spring 2027", status: "open" };
let created: Record<string, unknown>[] = [];

beforeEach(() => {
  created = [];
  setSession({ user: { id: "admin", name: "Admin", email: "a@andrew.cmu.edu", role: "admin" } });
  setAvailableSurfaces({ applicant: true, staff: true, adminSetup: true, staffCycles: [] });
  server.use(
    http.get("*/v1/admin/cycles", () => HttpResponse.json([SPRING])),
    http.get("*/v1/admin/cycles/:id/openings", () => HttpResponse.json([])),
    http.get("*/v1/admin/teams", () => HttpResponse.json([])),
    http.post("*/v1/admin/cycles", async ({ request }) => {
      created.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ ...SPRING, id: "cycle-new", status: "draft" }, { status: 201 });
    }),
  );
});

/** Renders the page and picks Spring 2027, which already exists. */
async function chooseSpring() {
  const user = userEvent.setup();
  await renderApp("/admin/setup");
  await user.selectOptions(await screen.findByLabelText("Semester"), "Spring");
  await user.type(screen.getByLabelText("Year"), "2027");
  return user;
}

const nameBox = () => screen.getByLabelText<HTMLInputElement>("Cycle name");

describe("creating a cycle", () => {
  it("suggests a free name when that semester already has a cycle", async () => {
    const user = await chooseSpring();

    await waitFor(() => expect(nameBox().value).toBe("Spring 2027 (round 2)"));
    expect(screen.getByText(/You already have a Spring 2027 cycle/)).toBeDefined();

    await user.type(screen.getByLabelText("Applications open"), "2090-01-01T10:00");
    await user.type(screen.getByLabelText("Applications close"), "2090-01-15T10:00");
    await user.click(screen.getByRole("button", { name: "Create this cycle" }));

    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({
      name: "Spring 2027 (round 2)",
      slug: "spring-2027-round-2",
    });
  });

  it("says which cycle is in the way when the typed name is taken, and sends nothing", async () => {
    const user = await chooseSpring();
    await user.clear(nameBox());
    await user.type(nameBox(), "spring 2027");

    expect(
      await screen.findByText("Spring 2027 already exists. Give this cycle a different name."),
    ).toBeDefined();
    await user.type(screen.getByLabelText("Applications open"), "2090-01-01T10:00");
    await user.type(screen.getByLabelText("Applications close"), "2090-01-15T10:00");
    await user.click(screen.getByRole("button", { name: "Create this cycle" }));

    expect(created).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/slug/i);
  });

  it("accepts an opening date in the past and says what that means", async () => {
    const user = await chooseSpring();
    await user.type(screen.getByLabelText("Applications open"), "2020-01-01T10:00");

    expect(
      await screen.findByText(
        "This date has passed, which is fine. Applications start when you open the cycle.",
      ),
    ).toBeDefined();
    await user.type(screen.getByLabelText("Applications close"), "2090-01-15T10:00");
    await user.click(screen.getByRole("button", { name: "Create this cycle" }));

    await waitFor(() => expect(created).toHaveLength(1));
  });

  it("refuses a closing date in the past", async () => {
    const user = await chooseSpring();
    await user.type(screen.getByLabelText("Applications open"), "2020-01-01T10:00");
    await user.type(screen.getByLabelText("Applications close"), "2020-01-15T10:00");
    await user.click(screen.getByRole("button", { name: "Create this cycle" }));

    expect(
      await screen.findByText("The closing date and time must be in the future."),
    ).toBeDefined();
    expect(created).toHaveLength(0);
  });
});

describe("deleting a cycle", () => {
  const summary = {
    name: "Spring 2027",
    deletable: true,
    applicants: 0,
    visitors: 1,
    committees: 2,
    forms: 3,
    staffGrants: 1,
    invitations: 0,
  };
  let deleted: string[] = [];

  function respond(body: object, status = 200) {
    deleted = [];
    server.use(
      http.get("*/v1/admin/cycles/:id/deletion", () => HttpResponse.json(body, { status })),
      http.delete("*/v1/admin/cycles/:id", ({ params }) => {
        deleted.push(String(params["id"]));
        return new HttpResponse(null, { status: 204 });
      }),
    );
  }

  async function selectSpring() {
    const user = userEvent.setup();
    await renderApp("/admin/setup");
    await screen.findByRole("option", { name: /Spring 2027/ });
    await user.selectOptions(screen.getByLabelText("Cycle"), SPRING.id);
    return user;
  }

  it("lists what goes and deletes only after a second click", async () => {
    respond(summary);
    const user = await selectSpring();

    await user.click(await screen.findByRole("button", { name: "Delete cycle…" }));
    expect(deleted).toHaveLength(0);
    for (const line of [
      "2 committees added to it",
      "3 application forms",
      "access for 1 director or reviewer",
      "1 student profile with no application started",
    ])
      expect(screen.getByText(line)).toBeDefined();
    expect(screen.queryByText(/invitation/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Delete Spring 2027" }));
    await waitFor(() => expect(deleted).toEqual([SPRING.id]));
    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>("Cycle").value).toBe(""));
  });

  it("backs out without deleting", async () => {
    respond(summary);
    const user = await selectSpring();
    await user.click(await screen.findByRole("button", { name: "Delete cycle…" }));
    await user.click(screen.getByRole("button", { name: "Keep it" }));

    expect(screen.getByRole("button", { name: "Delete cycle…" })).toBeDefined();
    expect(deleted).toHaveLength(0);
  });

  it("explains why a cycle with applications stays, and offers no button", async () => {
    respond({ ...summary, deletable: false, applicants: 4 });
    await selectSpring();

    expect(
      await screen.findByText(/4 students have started applying to Spring 2027/),
    ).toBeDefined();
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
  });

  it("shows nothing to somebody who may not delete cycles", async () => {
    respond({ name: "NotFound", message: "Not found" }, 404);
    await selectSpring();

    await screen.findByRole("heading", { name: "Choose the committees" });
    expect(screen.queryByText("Delete this cycle")).toBeNull();
  });
});

describe("moving a cycle along", () => {
  const DRAFT = { id: "cycle-new", slug: "fall-2027", name: "Fall 2027", status: "draft" };
  let moves: unknown[] = [];

  beforeEach(() => {
    moves = [];
    server.use(
      http.get("*/v1/admin/cycles", () => HttpResponse.json([DRAFT])),
      http.get("*/v1/admin/cycles/:id/openings", () =>
        HttpResponse.json([
          {
            openingId: "o-1",
            teamId: "t-1",
            teamSlug: "design",
            teamName: "Design",
            status: "draft",
          },
        ]),
      ),
      http.post("*/v1/admin/cycles/:id/transition", async ({ request }) => {
        moves.push(await request.json());
        return HttpResponse.json({ ...DRAFT, status: "scheduled" });
      }),
    );
  });

  it("shows the current step, says what the next one does, and asks before doing it", async () => {
    const user = userEvent.setup();
    await renderApp("/admin/setup");
    await screen.findByRole("option", { name: "Fall 2027 (being set up)" });
    await user.selectOptions(screen.getByLabelText("Cycle"), DRAFT.id);

    const steps = await screen.findByRole("list", { name: "Steps of a cycle" });
    expect(within(steps).getByText("Set up").getAttribute("aria-current")).toBe("step");
    expect(within(steps).getAllByRole("listitem")).toHaveLength(7);

    const step = within(await screen.findByRole("region", { name: "Open and close applications" }));
    expect(await step.findByText(/This marks setup as finished/)).toBeDefined();
    expect(step.getByText("You can open this once the cycle is scheduled.")).toBeDefined();
    await user.click(step.getByRole("button", { name: "Schedule it…" }));
    expect(moves).toEqual([]);

    await user.click(step.getByRole("button", { name: "Yes, schedule it" }));
    await waitFor(() => expect(moves).toEqual([{ status: "scheduled" }]));
  });

  it("keeps the form for a new cycle folded away once there is a cycle", async () => {
    await renderApp("/admin/setup");
    await screen.findByRole("option", { name: /Fall 2027/ });
    const fold = screen.getByText("Start a new cycle").closest("details");
    await waitFor(() => expect(fold?.open).toBe(false));
  });
});

describe("cycle names", () => {
  it("turns any name into a lowercase id", () => {
    expect(cycleSlug("  Spring 2027 (round 2)! ")).toBe("spring-2027-round-2");
    expect(cycleSlug("Été 2027")).toBe("ete-2027");
    expect(cycleSlug("???")).toBe("");
  });

  it("counts up until a name is free", () => {
    const taken = [{ slug: "fall-2027" }, { slug: "fall-2027-round-2" }];
    expect(freeCycleName("Fall 2027", taken)).toBe("Fall 2027 (round 3)");
    expect(freeCycleName("Spring 2027", taken)).toBe("Spring 2027");
  });
});
