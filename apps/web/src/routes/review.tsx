import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Clock3 } from "lucide-react";
import { useState } from "react";
import { z } from "zod";

import { RecruitArt } from "@/components/recruit/RecruitArt.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { absenceIsNormal } from "@/lib/queryClient";

export const Route = createFileRoute("/review")({
  validateSearch: z.object({ cycleId: z.string().optional() }),
  component: ReviewLayout,
});

function ReviewLayout() {
  const path = useLocation({ select: (location) => location.pathname });
  return path === "/review" || path === "/review/" ? <ReviewQueuePage /> : <Outlet />;
}

function ReviewQueuePage() {
  const navigate = useNavigate();
  const { cycleId: searchCycleId } = Route.useSearch();
  const surfaces = $api.useQuery("get", "/me", {});
  const cycles = surfaces.data?.staffCycles ?? [];
  const activeCycle = cycles.find((cycle) => cycle.id === searchCycleId) ?? cycles[0];
  const assignments = $api.useQuery(
    "get",
    "/cycles/{cycleId}/review/assignments",
    { params: { path: { cycleId: activeCycle?.id ?? "" } } },
    /*
     * Not found here means "you review nothing in this cycle". The cycle came
     * from /me, so it exists, and the server answers 404 to somebody with no
     * reviewer rights in it rather than say who has them. A director or an
     * administrator who reviews nothing sees an empty queue, not a failure.
     */
    { ...absenceIsNormal, enabled: activeCycle !== undefined },
  );
  const reviewsNothing = isNotFound(assignments.error);

  const board = surfaces.data?.boardReviewer === true;
  if (surfaces.isPending) {
    return (
      <main className="mx-auto w-full max-w-[1100px] px-4 py-8 sm:px-6 sm:py-12">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="mt-6 h-24 w-full" />
      </main>
    );
  }

  if (surfaces.isError) {
    return <QueueMessage title="Review queue unavailable" text="Refresh the page to try again." />;
  }

  if (cycles.length === 0 && surfaces.data?.boardReviewer) {
    return (
      <QueueMessage
        title="Senior Advisory Board reviewer"
        text="You can review submissions across all seven committees. No cycle is currently available."
      />
    );
  }
  if (cycles.length === 0) {
    return (
      <QueueMessage
        title="No review cycles assigned"
        text="A recruitment administrator needs to grant you access to a cycle before reviews appear here."
      />
    );
  }

  const list = assignments.data ?? [];
  const completed = list.filter((item) => item.reviewStatus === "submitted").length;

  return (
    <main className="mx-auto w-full max-w-[1100px] px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="chapter review">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            ScottyLabs Recruit
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
            Your reviews
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Read each application and enter your own assessment. Other reviews stay hidden until you
            submit yours.
          </p>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          <span>Recruitment cycle</span>
          <select
            value={activeCycle?.id ?? ""}
            onChange={(event) =>
              void navigate({
                to: "/review",
                search: { cycleId: event.currentTarget.value },
                replace: true,
              })
            }
            className="h-10 min-w-52 rounded-lg border border-input bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {cycles.map((cycle) => (
              <option key={cycle.id} value={cycle.id}>
                {cycle.name}
              </option>
            ))}
          </select>
        </label>
      </header>

      {board && activeCycle ? <BoardQueue key={activeCycle.id} cycleId={activeCycle.id} /> : null}
      <section aria-label="Review progress" className="mt-8 grid gap-3 sm:grid-cols-2">
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4">
          <span className="grid size-10 place-items-center rounded-xl bg-accent text-primary">
            <Clock3 className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs text-muted-foreground">{board ? "In your queue" : "Assigned"}</p>
            <p className="text-lg font-semibold">{list.length}</p>
            <p className="text-sm font-medium text-primary">
              {list.length - completed} left to review
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4">
          <span className="grid size-10 place-items-center rounded-xl bg-success-subtle text-success">
            <CheckCircle2 className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs text-muted-foreground">Submitted</p>
            <p className="text-lg font-semibold">
              {completed} of {list.length}
            </p>
          </div>
        </div>
      </section>

      {assignments.isPending ? (
        <div className="mt-6 space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : assignments.isError && !reviewsNothing ? (
        <p
          role="alert"
          className="mt-6 rounded-xl border border-danger-border bg-danger-subtle p-4 text-sm text-danger"
        >
          Could not load assignments for this cycle. Refresh the page or contact your recruitment
          administrator.
        </p>
      ) : list.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-border bg-card p-6">
          <h2 className="font-semibold text-foreground">
            {board ? "No reviews started yet" : "Nothing to review yet"}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {board
              ? "Choose an application above."
              : "New assignments will appear here when they are ready."}
          </p>
        </div>
      ) : (
        <>
          {completed > 0 && (
            <section className="mt-6 rounded-xl border bg-card p-5">
              <h2 className="font-semibold">Your submitted scores</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                These weighted scores reflect only your own reviews. Open a review to see the
                individual scores.
              </p>
              <ol className="mt-3 divide-y">
                {list
                  .filter((item) => item.ranking)
                  .map((item) => (
                    <li key={item.assignmentId}>
                      <Link
                        to="/review/$assignmentId"
                        params={{ assignmentId: item.assignmentId }}
                        search={{ cycleId: activeCycle!.id }}
                        className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm hover:underline"
                      >
                        <span>
                          {item.teamName} ? Rubric v{item.ranking!.rubricVersion} ? Review{" "}
                          {item.assignmentId.slice(0, 8)}
                        </span>
                        <strong>Score {item.ranking!.score}</strong>
                      </Link>
                    </li>
                  ))}
              </ol>
            </section>
          )}
          <ul className="mt-6 grid gap-3">
            {list.map((assignment) => (
              <li key={assignment.assignmentId}>
                <Link
                  to="/review/$assignmentId"
                  params={{ assignmentId: assignment.assignmentId }}
                  search={{ cycleId: activeCycle!.id }}
                  className="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:flex-row sm:items-center sm:justify-between"
                >
                  <span>
                    <span className="block font-semibold text-foreground group-hover:text-primary-strong">
                      {assignment.teamName} application
                    </span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      Assigned {new Date(assignment.assignedAt).toLocaleDateString()}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-primary-strong">
                    {assignment.reviewStatus === "submitted"
                      ? "Review submitted"
                      : assignment.reviewStatus === "draft"
                        ? "Continue review"
                        : "Start review"}
                    <span aria-hidden="true">&rarr;</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

function isNotFound(error: unknown) {
  return (
    typeof error === "object" && error !== null && "name" in error && error.name === "NotFound"
  );
}

function QueueMessage({ title, text }: { title: string; text: string }) {
  return (
    <main className="mx-auto w-full max-w-[1100px] px-4 py-8 sm:px-6 sm:py-12">
      <div className="workspace-intro">
        <div>
          <h1 className="text-4xl tracking-tight">{title}</h1>
          <p className="mt-3 max-w-[62ch] text-sm leading-6 text-muted-foreground">{text}</p>
          <Link
            to="/recruit"
            className="mt-5 inline-flex text-sm font-medium text-primary-strong underline underline-offset-4"
          >
            Visit ScottyLabs Recruit
          </Link>
        </div>
        <RecruitArt scene="review" className="staff-art" />
      </div>
    </main>
  );
}

function BoardQueue({ cycleId }: { cycleId: string }) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState("");
  const available = $api.useQuery("get", "/cycles/{cycleId}/review/assignments/board/available", {
    params: { path: { cycleId } },
  });
  const start = $api.useMutation(
    "post",
    "/cycles/{cycleId}/review/assignments/board/{applicationId}",
    {
      onSuccess: (data) => {
        void available.refetch();
        void navigate({
          to: "/review/$assignmentId",
          params: { assignmentId: data.assignmentId },
          search: { cycleId },
        });
      },
    },
  );
  const rows = available.data?.filter((item) => !filter || item.teamName === filter);
  return (
    <section className="mt-6 rounded-2xl border bg-card p-5 space-y-3">
      <h2 className="font-serif text-2xl">Senior Advisory Board</h2>
      <p className="text-sm text-muted-foreground">
        Open any submission to start your review. Opened applications move to your queue below.
        Scoring is available during the review period.
      </p>
      <select
        className="rounded-lg border p-2"
        aria-label="Filter by committee"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      >
        <option value="">All committees</option>
        {[...new Set(available.data?.map((item) => item.teamName))].map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      {available.isPending ? (
        <Skeleton className="h-16" />
      ) : available.isError ? (
        <p role="alert">Could not load submissions.</p>
      ) : null}
      {start.isError ? (
        <p role="alert">This application is unavailable. Refresh the queue.</p>
      ) : null}
      <ul className="divide-y max-h-96 overflow-auto">
        {rows?.map((item) => (
          <li
            key={item.applicationId}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <div>
              <strong>
                {item.teamName} / {item.applicationId.slice(0, 8)}
              </strong>
              <p className="text-sm text-muted-foreground">
                Submitted {new Date(item.submittedAt).toLocaleString()}
              </p>
            </div>
            <button
              type="button"
              className="rounded-full bg-primary px-4 py-2 text-primary-foreground hover:bg-primary-strong disabled:opacity-50"
              disabled={start.isPending}
              onClick={() =>
                start.mutate({ params: { path: { cycleId, applicationId: item.applicationId } } })
              }
            >
              Open application
            </button>
          </li>
        ))}
      </ul>
      {rows?.length === 0 ? <p>No unopened applications here.</p> : null}
    </section>
  );
}
