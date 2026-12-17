import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

  it("shows applicant answers as read only and saves rubric edits as a draft", async () => {
    const user = userEvent.setup();
    await renderApp(`/review/assignment-1?cycleId=${CYCLE_ID}`);

    expect(await screen.findByText("I want to build tools for CMU.")).toBeDefined();
    expect(screen.getByText("Why Labrador?")).toBeDefined();
    expect(screen.getAllByRole("textbox")).toEqual([
      screen.getByRole("textbox", { name: "Reviewer comments" }),
    ]);
    expect(screen.queryByDisplayValue("I want to build tools for CMU.")).toBeNull();
    await user.selectOptions(screen.getByRole("combobox", { name: "Score Motivation" }), "4");

    await waitFor(() => expect(reviewDraftCalls).toHaveLength(1), { timeout: 5_000 });
    expect(reviewDraftCalls[0]?.scores).toEqual([{ criterionId: "criterion-1", score: 4 }]);
    expect(screen.queryByRole("region", { name: /submitted peer reviews/i })).toBeNull();
  });

  it("requires completed rubric fields, then submits explicitly before showing peer reviews", async () => {
    const user = userEvent.setup();
    await renderApp(`/review/assignment-1?cycleId=${CYCLE_ID}`);

    const submit = await screen.findByRole("button", { name: "Submit review" });
    expect(submit).toHaveProperty("disabled", true);
    await user.selectOptions(screen.getByRole("combobox", { name: "Score Motivation" }), "5");
    await user.selectOptions(screen.getByRole("combobox", { name: /recommendation/i }), "yes");
    await user.selectOptions(screen.getByRole("combobox", { name: /confidence/i }), "high");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Submit review" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    expect(screen.queryByText("Peer review notes")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Submit review" }));

    await waitFor(() => expect(reviewSubmitCalls).toHaveLength(1));
    const peerSection = await screen.findByRole("region", { name: /submitted peer reviews/i });
    expect(within(peerSection).getByText("Peer review notes")).toBeDefined();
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
