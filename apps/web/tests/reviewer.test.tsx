import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_REVIEW_ASSIGNMENT,
  DEFAULT_REVIEW_DETAIL,
  reviewDraftCalls,
  reviewSubmitCalls,
  setAvailableSurfaces,
  setReviewAssignments,
  setReviewDetail,
  setSession,
} from "./msw/handlers.ts";
import { server } from "./msw/server.ts";
import { renderApp } from "./render.tsx";

const STAFF = {
  user: { id: "staff-1", name: "Sam Reviewer", email: "sam@andrew.cmu.edu", role: "user" as const },
};
const CYCLE_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  setSession(STAFF);
  setAvailableSurfaces({
    applicant: true,
    staff: true,
    adminSetup: false,
    staffCycles: [{ id: CYCLE_ID, name: "Spring 2027 Recruitment" }],
  });
  setReviewAssignments([DEFAULT_REVIEW_ASSIGNMENT]);
  setReviewDetail({ ...DEFAULT_REVIEW_DETAIL, review: null, peerReviews: [] });
});

describe("reviewer workspace", () => {
  it("lists cycle assignments and links to the selected application", async () => {
    await renderApp("/review");

    expect(await screen.findByRole("heading", { name: "Your reviews" })).toBeDefined();
    expect(await screen.findByRole("link", { name: /labrador application/i })).toBeDefined();
  });

  it("puts what is left first, and a finished review's own score beside it", async () => {
    setReviewAssignments([
      {
        ...DEFAULT_REVIEW_ASSIGNMENT,
        assignmentId: "assignment-done",
        teamName: "Design",
        reviewStatus: "submitted",
        ranking: { rubricVersion: 1, score: "82.50", place: 1 },
      },
      DEFAULT_REVIEW_ASSIGNMENT,
    ]);
    await renderApp("/review");

    const rows = (await screen.findAllByRole("link", { name: /this review|done/i })).map(
      (row) => row.textContent ?? "",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/Labrador application 1/);
    expect(rows[1]).toMatch(/Design application 1.*You scored it 82\.50/);
    // No internal numbers and no stray characters.
    expect(document.body.textContent).not.toMatch(/ \? |Rubric v|assignment-/);
  });

  it("shows an empty queue, not an error, to staff who review nothing in the cycle", async () => {
    // The server's answer to somebody with no reviewer rights in a cycle.
    server.use(
      http.get("*/v1/cycles/:cycleId/review/assignments", () =>
        HttpResponse.json({ name: "NotFound", message: "Not found" }, { status: 404 }),
      ),
    );

    await renderApp("/review");

    expect(await screen.findByRole("heading", { name: "Nothing to review yet" })).toBeDefined();
    expect(screen.queryByText(/could not load assignments/i)).toBeNull();
  });

  it("shows applicant answers as read only and saves rubric edits as a draft", async () => {
    const user = userEvent.setup();
    await renderApp(`/review/assignment-1?cycleId=${CYCLE_ID}`);

    expect(await screen.findByText("I want to build tools for CMU.")).toBeDefined();
    expect(screen.getByText("Why Labrador?")).toBeDefined();
    expect(screen.getAllByRole("textbox")).toEqual([
      screen.getByRole("textbox", { name: "Comments" }),
    ]);
    expect(screen.queryByDisplayValue("I want to build tools for CMU.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Score Motivation 4" }));

    await waitFor(() => expect(reviewDraftCalls).toHaveLength(1), { timeout: 5_000 });
    expect(reviewDraftCalls[0]?.scores).toEqual([{ criterionId: "criterion-1", score: 4 }]);
    expect(screen.queryByRole("region", { name: /submitted peer reviews/i })).toBeNull();
  });

  it("requires completed rubric fields, then confirms submission without revealing peers", async () => {
    const user = userEvent.setup();
    await renderApp(`/review/assignment-1?cycleId=${CYCLE_ID}`);

    const submit = await screen.findByRole("button", { name: "Submit review" });
    expect(submit).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Score Motivation 5" }));
    await user.click(screen.getByRole("radio", { name: "Yes" }));
    await user.click(screen.getByRole("button", { name: "Confidence high" }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Submit review" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    expect(screen.queryByText("Peer review notes")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Submit review" }));

    await waitFor(() => expect(reviewSubmitCalls).toHaveLength(1));
    expect(await screen.findByRole("button", { name: "Edit review" })).toBeDefined();
    expect(screen.queryByRole("region", { name: /submitted peer reviews/i })).toBeNull();
  });

  it("keeps peer reviews hidden on a saved draft", async () => {
    setReviewDetail({
      ...DEFAULT_REVIEW_DETAIL,
      review: {
        id: "review-1",
        status: "draft",
        scores: [],
        recommendation: null,
        confidence: null,
        comments: null,
        submittedAt: null,
      },
      peerReviews: [],
    });

    await renderApp(`/review/assignment-1?cycleId=${CYCLE_ID}`);

    expect(await screen.findByRole("heading", { name: "Your review" })).toBeDefined();
    expect(screen.queryByText("Submitted peer reviews")).toBeNull();
  });
});
