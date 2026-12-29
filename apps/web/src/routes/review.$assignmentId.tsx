import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { DynamicFormRenderer } from "@/components/forms/DynamicFormRenderer.tsx";
import { ReviewDecision, ReviewScale } from "@/components/review-controls";
import { Button } from "@/components/ui/button.tsx";
import { Label, Textarea } from "@/components/ui/field.tsx";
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
  editDeadline?: string | null;
  now?: string;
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
  const [editing, setEditing] = useState(false);
  const [expired, setExpired] = useState(false);
  const savedSnapshot = useRef("");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const detail = assignment.data as AssignmentDetail | undefined;
  const submitted = detail?.review?.status === "submitted";

  const deadline = detail?.editDeadline;
  const serverNow = detail?.now;
  /*
   * How far the server's clock is from this one. In the test cycle that can be
   * weeks (ADR 0014), and a deadline is only ever judged on the server's.
   */
  const ahead = serverNow ? Date.parse(serverNow) - assignment.dataUpdatedAt : 0;
  const canEdit = submitted && !!deadline && !expired && Date.parse(deadline) > Date.now() + ahead;
  useEffect(() => {
    setExpired(false);
    if (!deadline) return;
    let timer: number;
    function check(endsAt: number) {
      const remaining = endsAt - Date.now() - ahead;
      if (!Number.isFinite(remaining) || remaining <= 0) setExpired(true);
      else timer = window.setTimeout(() => check(endsAt), Math.min(remaining, 2147483647));
    }
    check(Date.parse(deadline));
    return () => window.clearTimeout(timer);
  }, [deadline, ahead]);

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
        if (editing) {
          setEditing(false);
          void assignment.refetch();
        }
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
      onSuccess: (_result, variables) => {
        savedSnapshot.current = JSON.stringify(variables.body);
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

  const locked =
    (submitted && !(editing && canEdit)) ||
    (editing && saveDraft.isPending) ||
    submitReview.isPending;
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
        Back to your reviews
      </Link>
      <header className="mt-5 flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            {detail.teamName}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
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
          <span className="rounded-full border border-success-border bg-success-subtle px-3 py-1.5 text-sm font-medium text-success">
            Review submitted
          </span>
        ) : (
          <p aria-live="polite" className="text-sm text-muted-foreground">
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
          className="rounded-2xl border border-border bg-card p-5 sm:p-7"
        >
          <h2 id="application-answers" className="text-xl font-semibold tracking-tight">
            Their answers
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Submitted answers are read-only.</p>
          <div className="mt-6 space-y-8">
            {detail.responses.map((response, index) => (
              <section key={`${response.title}-${index}`} aria-labelledby={`response-${index}`}>
                <div className="mb-4 border-b border-border pb-3">
                  <h3 id={`response-${index}`} className="font-semibold text-foreground">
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
            You can read this application now. You can score it once reviews have started and the
            director has published a rubric.
          </p>
        ) : (
          <section
            aria-labelledby="rubric"
            className="rounded-2xl border border-border bg-card p-5 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="rubric" className="text-xl font-semibold tracking-tight">
                  Your review
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Score each part on its own. Your work saves as you go.
                </p>
              </div>
              {submitted ? (
                <span className="text-xs font-medium text-muted-foreground">
                  {canEdit ? (editing ? "Editing" : "Submitted") : "Locked"}
                </span>
              ) : null}
            </div>

            <div className="mt-6 space-y-5">
              {detail.rubric.criteria.map((criterion) => (
                <div key={criterion.id} className="rounded-xl bg-muted p-4">
                  <Label
                    htmlFor={`score-${criterion.id}`}
                    className="text-sm font-semibold text-foreground"
                  >
                    {criterion.name}
                  </Label>
                  {criterion.description ? (
                    <p className="mt-1 text-sm leading-5 text-muted-foreground">
                      {criterion.description}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {criterion.minimumScore} is the lowest, {criterion.maximumScore} the highest.
                    {Number(criterion.weight) === 1
                      ? null
                      : ` Counts ${Number(criterion.weight)} times.`}
                  </p>
                  <ReviewScale
                    id={`score-${criterion.id}`}
                    label={`Score ${criterion.name}`}
                    min={criterion.minimumScore}
                    max={criterion.maximumScore}
                    value={scoreMap.get(criterion.id)}
                    disabled={locked}
                    onPick={(score) => setScore(criterion.id, score)}
                  />
                </div>
              ))}

              <div className="grid gap-4 sm:grid-cols-2">
                <ReviewDecision
                  recommendation={draft.recommendation}
                  confidence={draft.confidence}
                  disabled={locked}
                  onRecommend={(recommendation) => setDraft({ ...draft, recommendation })}
                  onConfidence={(confidence) => setDraft({ ...draft, confidence })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="review-comments">Comments</Label>
                <Textarea
                  id="review-comments"
                  maxLength={10000}
                  disabled={locked}
                  value={draft.comments ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, comments: event.currentTarget.value || null })
                  }
                  className="min-h-32 rounded-lg bg-card"
                />
                <p className="text-xs text-muted-foreground">
                  Only this committee’s director and the Director of ScottyLabs can read these.
                  Applicants never do.
                </p>
              </div>
            </div>

            {submitted && (
              <div className="mt-6 space-y-3 border-t border-border pt-5 text-sm">
                <p role="status" className="font-medium text-success">
                  {editing
                    ? "Your submitted review stays on file until you save changes."
                    : "Your review has been saved and submitted."}
                </p>
                {canEdit && deadline ? (
                  <p>You can edit until {new Date(deadline).toLocaleString()}.</p>
                ) : (
                  <p>Editing is closed.</p>
                )}
                {editing ? (
                  <>
                    {saveState === "error" && (
                      <p role="alert">
                        Changes could not be saved. Check your connection and the review deadline.
                      </p>
                    )}
                    {!canEdit && (
                      <p role="alert">
                        The review deadline has passed. Your changes were not saved.
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        disabled={!canEdit || !canSubmit || saveDraft.isPending}
                        onClick={() => saveDraft.mutate({ params: { path }, body: draft })}
                      >
                        {saveDraft.isPending ? "Saving..." : "Save changes"}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={saveDraft.isPending}
                        onClick={() => {
                          setDraft(JSON.parse(savedSnapshot.current) as ReviewDraft);
                          setEditing(false);
                          setSaveState("saved");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </>
                ) : canEdit ? (
                  <Button onClick={() => setEditing(true)}>Edit review</Button>
                ) : null}
              </div>
            )}
            {!submitted ? (
              <div className="mt-6 border-t border-border pt-5">
                <p className="mb-3 text-xs leading-5 text-muted-foreground">
                  Other reviewers never see your scores or comments.
                </p>
                {submitReview.isError ? (
                  <p
                    role="alert"
                    className="mb-3 rounded-lg border border-danger-border bg-danger-subtle p-3 text-sm text-danger"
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
                  <p className="mt-2 text-xs text-muted-foreground">
                    To submit, give every score, a recommendation and how sure you are.
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        )}
      </div>

      {submitted && detail.peerReviews.length > 0 ? (
        <section
          aria-labelledby="peer-reviews"
          className="mt-6 rounded-2xl border border-border bg-accent/60 p-5 sm:p-7"
        >
          <h2 id="peer-reviews" className="text-xl font-semibold tracking-tight text-foreground">
            Submitted peer reviews
          </h2>
          <ul className="mt-4 grid gap-4 md:grid-cols-2">
            {detail.peerReviews.map((peer, index) => (
              <li
                key={`${peer.submittedAt}-${index}`}
                className="rounded-xl border border-border bg-card p-4"
              >
                <p className="text-sm font-semibold">
                  Recommendation: {peer.recommendation?.replaceAll("_", " ") ?? "Not provided"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Confidence: {peer.confidence ?? "Not provided"}
                </p>
                <p className="mt-2 text-sm leading-6 text-foreground">
                  {peer.comments || "No comments"}
                </p>
                <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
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
        </section>
      ) : null}
    </main>
  );
}
