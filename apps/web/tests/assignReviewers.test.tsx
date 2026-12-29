import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DistributeReviews } from "@/components/DistributeReviews.tsx";
import { getQueryClient } from "@/lib/queryClient";

import { server } from "./msw/server.ts";

const EMPTY = { pools: [], atLeastFrom: [], keepApart: [], maxPerReviewer: null, dueAt: null };
const PLAN = {
  token: "preview-token",
  applied: false,
  target: 2,
  applications: 6,
  unfilled: 1,
  shortApplications: 1,
  shortfalls: [{ pool: "Returning", applications: 1, reads: 1 }],
  loads: [
    { reviewerId: "ana", existing: 1, added: 5 },
    { reviewerId: "cam", existing: 0, added: 6 },
  ],
  additions: Array.from({ length: 11 }, (_, i) => ({ applicationId: `${i}`, reviewerId: "ana" })),
};

let saves: unknown[] = [];
let runs: { token?: string }[] = [];
const onAssigned = vi.fn<() => void>();

beforeEach(() => {
  saves = [];
  runs = [];
  onAssigned.mockClear();
  server.use(
    http.get("*/v1/cycles/c/teams/t/matching", () =>
      HttpResponse.json({ reads: 3, policy: EMPTY, reviewClosesAt: "2090-01-20T12:00:00.000Z" }),
    ),
    http.put("*/v1/cycles/c/teams/t/matching", async ({ request }) => {
      const body = await request.json();
      saves.push(body);
      return HttpResponse.json({ ...(body as object), reviewClosesAt: null });
    }),
    http.post("*/v1/cycles/c/teams/t/distribution", async ({ request }) => {
      const body = (await request.json()) as { token?: string };
      runs.push(body);
      return HttpResponse.json({ ...PLAN, applied: body.token !== undefined });
    }),
  );
});

async function open(queries = getQueryClient()) {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={queries}>
      <DistributeReviews cycleId="c" teamId="t" onAssigned={onAssigned} />
    </QueryClientProvider>,
  );
  await user.click(screen.getByText("Assign reviewers"));
  await screen.findByLabelText("People who read each application");
  return user;
}

async function replace(user: ReturnType<typeof userEvent.setup>, box: HTMLElement, text: string) {
  await user.clear(box);
  await user.type(box, text);
}

describe("assigning reviewers", () => {
  it("saves the director's rules, previews, and assigns only after a second click", async () => {
    const user = await open();
    await replace(user, screen.getByLabelText("People who read each application"), "2");
    await replace(user, screen.getByLabelText("Group name"), "Returning");
    await user.type(screen.getByLabelText("Andrew IDs"), "ana, ben");
    await user.type(screen.getByLabelText("At least this many on every application"), "1");
    await user.click(screen.getByRole("button", { name: "Add another group" }));
    await user.type(screen.getAllByLabelText("Group name")[1]!, "New");
    await user.type(screen.getAllByLabelText("Andrew IDs")[1]!, "cam dee");
    await user.click(screen.getByText("More options"));
    await user.type(screen.getByLabelText("Most applications per reviewer"), "8");
    await user.type(screen.getByLabelText("First reviewer to keep apart"), "ana");
    await user.type(screen.getByLabelText("Second reviewer to keep apart"), "cam");
    await user.click(screen.getByRole("button", { name: "Keep apart" }));
    await user.click(screen.getByRole("button", { name: "Save and preview" }));

    expect(await screen.findByText(/This assigns 11 reads across 6 applications/)).toBeDefined();
    expect(saves).toEqual([
      {
        reads: 2,
        policy: {
          pools: [
            { label: "Returning", reviewerIds: ["ana", "ben"] },
            { label: "New", reviewerIds: ["cam", "dee"] },
          ],
          atLeastFrom: [{ pool: "Returning", count: 1 }],
          keepApart: [["ana", "cam"]],
          maxPerReviewer: 8,
          dueAt: null,
        },
      },
    ]);
    expect(runs).toEqual([{}]);
    expect(screen.getByText("1 application has too few readers from Returning.")).toBeDefined();
    const plan = screen.getByRole("region", { name: "Assignment plan" });
    expect(within(plan).getByRole("row", { name: "ana 1 5 6" })).toBeDefined();
    expect(onAssigned).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Assign 11 reads" }));
    expect(await screen.findByText("Done. 11 reads assigned.")).toBeDefined();
    expect(runs).toEqual([{}, { token: "preview-token" }]);
    expect(onAssigned).toHaveBeenCalledOnce();
  });

  it("keeps the number of reviews in step with the ranking, which edits it too", async () => {
    const queries = getQueryClient();
    const user = await open(queries);
    const reads = () =>
      screen.getByLabelText<HTMLInputElement>("People who read each application").value;
    expect(reads()).toBe("3");
    await user.type(screen.getByLabelText("Andrew IDs"), "ana");

    // Changed on the ranking, which asks for these settings again.
    server.use(
      http.get("*/v1/cycles/c/teams/t/matching", () =>
        HttpResponse.json({ reads: 4, policy: EMPTY, reviewClosesAt: null }),
      ),
    );
    await queries.invalidateQueries({
      queryKey: ["get", "/cycles/{cycleId}/teams/{teamId}/matching"],
    });
    await waitFor(() => expect(reads()).toBe("4"));
    expect(screen.getByLabelText<HTMLInputElement>("Andrew IDs").value).toBe("ana");

    // Changed here, so the ranking has to ask again.
    const ranking = ["get", "/cycles/{cycleId}/teams/{teamId}/rankings", { params: {} }];
    queries.setQueryData(ranking, { requiredReads: 4 });
    await user.click(screen.getByRole("button", { name: "Save and preview" }));
    await waitFor(() => expect(queries.getQueryState(ranking)?.isInvalidated).toBe(true));
  });

  it("drops the preview as soon as a rule changes", async () => {
    const user = await open();
    await user.type(screen.getByLabelText("Andrew IDs"), "ana");
    await user.click(screen.getByRole("button", { name: "Save and preview" }));
    await screen.findByRole("button", { name: "Assign 11 reads" });

    await user.type(screen.getByLabelText("Andrew IDs"), ", ben");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Assign/ })).toBeNull());
  });

  it("shows the server's reason and previews nothing when the rules can't work", async () => {
    server.use(
      http.put("*/v1/cycles/c/teams/t/matching", () =>
        HttpResponse.json(
          {
            name: "ValidationFailed",
            message: "New has 1 reviewers, but every application needs 2.",
          },
          { status: 422 },
        ),
      ),
    );
    const user = await open();
    await user.type(screen.getByLabelText("Andrew IDs"), "ana");
    await user.click(screen.getByRole("button", { name: "Save and preview" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/New has 1 reviewers/);
    expect(runs).toHaveLength(0);
  });
});
