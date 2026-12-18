import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { DynamicFormRenderer } from "@/components/forms/DynamicFormRenderer.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label, Select, Textarea } from "@/components/ui/field.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";

export const Route = createFileRoute("/review/$assignmentId")({
  validateSearch: z.object({ cycleId: z.string() }),
  component: ReviewAssignmentPage,
});

interface ScoreDraft {
  criterionId: string;
  score: number;
}

interface ReviewDraft {
  scores: ScoreDraft[];
  recommendation: "strong_yes" | "yes" | "unsure" | "no" | "strong_no" | null;
  confidence: "high" | "medium" | "low" | null;
  comments: string | null;
}

type AssignmentDetail = {
  assignmentId: string;
  teamName: string;
  submittedAt: string | null;
  responses: Array<{
    title: string;
    description: string | null;
    questions: import("@recruit/common").QuestionDefinition[];
    answers: import("@recruit/common").AnswerMap;
  }>;
  rubric: {
    version: number;
    criteria: Array<{
      id: string;
      name: string;
      description: string | null;
      minimumScore: number;
      maximumScore: number;
      weight: string;
    }>;
  };
  review: {
    status: "draft" | "submitted";
    recommendation: ReviewDraft["recommendation"];
    confidence: ReviewDraft["confidence"];
    comments: string | null;
    scores: ScoreDraft[];
  } | null;
  peerReviews: Array<{
    recommendation: ReviewDraft["recommendation"];
    confidence: ReviewDraft["confidence"];
    comments: string | null;
    submittedAt: string;
    scores: ScoreDraft[];
  }>;
};

function ReviewAssignmentPage() {
  const { assignmentId } = Route.useParams();
  const { cycleId } = Route.useSearch();
  return (
    <AssignmentEditor key={cycleId + assignmentId} cycleId={cycleId} assignmentId={assignmentId} />
  );
}

function AssignmentEditor({ cycleId, assignmentId }: { cycleId: string; assignmentId: string }) {
  const path = { cycleId, assignmentId };
  const assignment = $api.useQuery("get", "/cycles/{cycleId}/review/assignments/{assignmentId}", {
    params: { path },
  });
  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  const savedSnapshot = useRef("");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const detail = assignment.data as AssignmentDetail | undefined;
  const submitted = detail?.review?.status === "submitted";

  useEffect(() => {
    if (!detail || draft !== null) return;
    const initial: ReviewDraft = {
      scores: detail.review?.scores ?? [],
      recommendation: detail.review?.recommendation ?? null,
      confidence: detail.review?.confidence ?? null,
      comments: detail.review?.comments ?? null,
    };
    savedSnapshot.current = JSON.stringify(initial);
    setDraft(initial);
  }, [detail, draft]);

  const saveDraft = $api.useMutation(
    "patch",
    "/cycles/{cycleId}/review/assignments/{assignmentId}/draft",
    {
      onSuccess: (_result, variables) => {
        savedSnapshot.current = JSON.stringify(variables.body);
        setSaveState("saved");
      },
      onError: () => setSaveState("error"),
    },
  );

  const submitReview = $api.useMutation(
    "post",
    "/cycles/{cycleId}/review/assignments/{assignmentId}/submit",
    {
      onSuccess: () => {
        setSaveState("saved");
        void assignment.refetch();
      },
    },
  );

  useEffect(() => {
    if (
      !detail ||
      !draft ||
      submitted ||
      submitReview.isPending ||
      submitReview.isSuccess ||
      saveDraft.isPending ||
      JSON.stringify(draft) === savedSnapshot.current
    )
      return;
    if (saveDraft.isError && JSON.stringify(saveDraft.variables?.body) === JSON.stringify(draft))
      return;
    setSaveState("saving");
    const timer = window.setTimeout(() => {
      saveDraft.mutate({ params: { path }, body: draft });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    draft,
    detail,
    submitted,
    submitReview.isPending,
    submitReview.isSuccess,
    saveDraft.isPending,
  ]);

  if (assignment.isPending) {
    return (
      <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-6 sm:py-12">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="mt-6 h-48 w-full" />
      </main>
    );
  }

  if (assignment.isError || !detail) {
    return (
      <main className="mx-auto w-full max-w-[1000px] px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-semibold">Review unavailable</h1>
        <p role="alert" className="mt-3 text-sm text-muted-foreground">
          This assignment could not be loaded. It may have been removed or your access may have
          changed.
        </p>
        <Link
          to="/review"
          className="mt-5 inline-flex text-sm font-medium text-primary-strong underline underline-offset-4"
        >
          Back to your queue
        </Link>
      </main>
    );
  }

  if (!draft) return null;

  const scoreMap = new Map(draft.scores.map((score) => [score.criterionId, score.score]));
  const allScoresEntered = detail.rubric.criteria.every((criterion) => scoreMap.has(criterion.id));
  const canSubmit = allScoresEntered && draft.recommendation !== null && draft.confidence !== null;

  function setScore(criterionId: string, score: number) {
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        scores: [
          ...current.scores.filter((item) => item.criterionId !== criterionId),
          { criterionId, score },
        ],
      };
    });
  }

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-6 sm:py-12">
      <Link
        to="/review"
        search={{ cycleId }}
        className="text-sm font-medium text-primary-strong underline underline-offset-4"
      >
        Back to review queue
      </Link>
      <header className="mt-5 flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            {detail.teamName}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
            Application review
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Submitted{" "}
            {detail.submittedAt
              ? new Date(detail.submittedAt).toLocaleDateString()
              : "date unavailable"}
          </p>
        </div>
        {submitted ? (
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800">
            Review submitted
          </span>
        ) : (
          <p aria-live="polite" className="text-sm text-slate-600">
            {saveState === "saving"
              ? "Saving draft..."
              : saveState === "error"
                ? "Draft not saved. Check your connection and keep this page open."
                : "Draft saved"}
          </p>
        )}
      </header>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.8fr)]">
        <section
          aria-labelledby="application-answers"
          className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7"
        >
          <h2 id="application-answers" className="text-xl font-semibold tracking-tight">
            Applicant responses
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Submitted answers are read-only.</p>
          <div className="mt-6 space-y-8">
            {detail.responses.map((response, index) => (
              <section key={`${response.title}-${index}`} aria-labelledby={`response-${index}`}>
                <div className="mb-4 border-b border-slate-200 pb-3">
                  <h3 id={`response-${index}`} className="font-semibold text-slate-950">
                    {response.title}
                  </h3>
                  {response.description ? (
                    <p className="mt-1 text-sm text-muted-foreground">{response.description}</p>
                  ) : null}
                </div>
                <DynamicFormRenderer
                  questions={response.questions}
                  answers={response.answers}
                  mode="readonly"
                />
              </section>
            ))}
          </div>
        </section>

        {detail.rubric.version === 0 ? (
          <p className="rounded-xl border p-5">
            You can read this submission now. Scoring opens once the director publishes a rubric and
            the review period starts.
          </p>
        ) : (
          <section
            aria-labelledby="rubric"
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="rubric" className="text-xl font-semibold tracking-tight">
                  Your review
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Rubric version {detail.rubric.version}
                </p>
              </div>
              {submitted ? (
                <span className="text-xs font-medium text-slate-500">Locked</span>
              ) : null}
            </div>

            <div className="mt-6 space-y-5">
              {detail.rubric.criteria.map((criterion) => (
                <div key={criterion.id} className="rounded-xl bg-slate-50 p-4">
                  <Label
                    htmlFor={`score-${criterion.id}`}
                    className="text-sm font-semibold text-slate-900"
                  >
                    {criterion.name}
                  </Label>
                  {criterion.description ? (
                    <p className="mt-1 text-sm leading-5 text-slate-600">{criterion.description}</p>
                  ) : null}
                  <p className="mt-1 text-xs text-slate-500">
                    Relative weight {Number(criterion.weight)} · Score {criterion.minimumScore} to{" "}
                    {criterion.maximumScore}
                  </p>
                  <Select
                    id={`score-${criterion.id}`}
                    aria-label={`Score ${criterion.name}`}
                    disabled={submitted}
                    value={scoreMap.get(criterion.id)?.toString() ?? ""}
                    onChange={(event) => setScore(criterion.id, Number(event.currentTarget.value))}
                    className="mt-3 w-full rounded-lg border-slate-300 bg-white"
                  >
                    <option value="">Choose a score</option>
                    {Array.from(
                      { length: criterion.maximumScore - criterion.minimumScore + 1 },
                      (_, index) => criterion.minimumScore + index,
                    ).map((score) => (
                      <option key={score} value={score}>
                        {score}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="recommendation">
                    Recommendation <span className="text-destructive">Required to submit</span>
                  </Label>
                  <Select
                    id="recommendation"
                    disabled={submitted}
                    value={draft.recommendation ?? ""}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        recommendation: (event.currentTarget.value ||
                          null) as ReviewDraft["recommendation"],
                      })
                    }
                    className="w-full rounded-lg border-slate-300 bg-white"
                  >
                    <option value="">Choose one</option>
                    <option value="strong_yes">Strong yes</option>
                    <option value="yes">Yes</option>
                    <option value="unsure">Unsure</option>
                    <option value="no">No</option>
                    <option value="strong_no">Strong no</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confidence">
                    Confidence <span className="text-destructive">Required to submit</span>
                  </Label>
                  <Select
                    id="confidence"
                    disabled={submitted}
                    value={draft.confidence ?? ""}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        confidence: (event.currentTarget.value ||
                          null) as ReviewDraft["confidence"],
                      })
                    }
                    className="w-full rounded-lg border-slate-300 bg-white"
                  >
                    <option value="">Choose one</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="review-comments">Reviewer comments</Label>
                <Textarea
                  id="review-comments"
                  maxLength={10000}
                  disabled={submitted}
                  value={draft.comments ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, comments: event.currentTarget.value || null })
                  }
                  className="min-h-32 rounded-lg border-slate-300 bg-white"
                />
                <p className="text-xs text-slate-500">
                  Internal to the review team. Up to 10,000 characters.
                </p>
              </div>
            </div>

            {!submitted ? (
              <div className="mt-6 border-t border-slate-200 pt-5">
                <p className="mb-3 text-xs leading-5 text-slate-600">
                  Your review remains private to you until you submit. After submission, eligible
                  peers' submitted reviews become visible.
                </p>
                {submitReview.isError ? (
                  <p
                    role="alert"
                    className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"
                  >
                    We could not submit your review. Your draft remains available; try again when
                    your connection is back.
                  </p>
                ) : null}
                <Button
                  className="w-full"
                  disabled={
                    !canSubmit ||
                    submitReview.isPending ||
                    submitReview.isSuccess ||
                    saveDraft.isPending
                  }
                  onClick={() => submitReview.mutate({ params: { path }, body: draft })}
                >
                  {submitReview.isPending ? "Submitting..." : "Submit review"}
                </Button>
                {!canSubmit ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Complete every score, recommendation, and confidence to submit.
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        )}
      </div>

      {submitted ? (
        <section
          aria-labelledby="peer-reviews"
          className="mt-6 rounded-2xl border border-border bg-accent/60 p-5 sm:p-7"
        >
          <h2 id="peer-reviews" className="text-xl font-semibold tracking-tight text-slate-950">
            Submitted peer reviews
          </h2>
          {detail.peerReviews.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No peer reviews are available yet.</p>
          ) : (
            <ul className="mt-4 grid gap-4 md:grid-cols-2">
              {detail.peerReviews.map((peer, index) => (
                <li
                  key={`${peer.submittedAt}-${index}`}
                  className="rounded-xl border border-border bg-white p-4"
                >
                  <p className="text-sm font-semibold">
                    Recommendation: {peer.recommendation?.replaceAll("_", " ") ?? "Not provided"}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    Confidence: {peer.confidence ?? "Not provided"}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">
                    {peer.comments || "No comments"}
                  </p>
                  <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
                    {peer.scores.map((score) => {
                      const criterion = detail.rubric.criteria.find(
                        (item) => item.id === score.criterionId,
                      );
                      return (
                        <li key={score.criterionId}>
                          {criterion?.name ?? "Criterion"}: {score.score}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </main>
  );
}
