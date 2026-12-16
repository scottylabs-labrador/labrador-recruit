import { useQueries } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowUpRight, CheckCircle2, ClipboardCheck, Users } from "lucide-react";
import { cn } from "@/lib/utils";

import { CardGridSkeleton, EmptyState, ErrorState } from "@/components/recruitment/StateViews.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { percent, type CandidacyAggregate } from "@/lib/recruitment.ts";

export const Route = createFileRoute("/recruitment/$cycleId/")({
  component: CycleOverviewPage,
});

function CycleOverviewPage() {
  const { cycleId } = Route.useParams();
  const progress = $api.useQuery("get", "/recruitment/cycles/{cycleId}/progress", {
    params: { path: { cycleId } },
  });
  const committees = $api.useQuery("get", "/recruitment/cycles/{cycleId}/committees", {
    params: { path: { cycleId } },
  });
  const queue = $api.useQuery("get", "/recruitment/cycles/{cycleId}/my-queue", {
    params: { path: { cycleId } },
  });

  const committeeList = committees.data ?? [];
  const aggregateQueries = useQueries({
    queries: committeeList.map((committee) =>
      $api.queryOptions("get", "/recruitment/cycles/{cycleId}/committees/{committeeId}/aggregates", {
        params: { path: { cycleId, committeeId: committee.id } },
      }),
    ),
  });

  if (progress.isError || committees.isError || queue.isError) {
    return <ErrorState title="Could not load this cycle" error={progress.error ?? committees.error ?? queue.error} />;
  }

  if (progress.isLoading || committees.isLoading || queue.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-56 w-full rounded-3xl" />
        <CardGridSkeleton />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  const queueList = queue.data ?? [];
  const applicantCount = progress.data?.applicationCount ?? 0;
  const candidacyCount = progress.data?.candidacyCount ?? 0;
  const assignedCount = queueList.length;
  const completedCount = queueList.filter((item) => item.submitted).length;
  const conflictedCount = queueList.filter((item) => item.status === "conflicted").length;
  const outstandingCount = assignedCount - completedCount - conflictedCount;
  const aggregatesReady = aggregateQueries.every((query) => query.isSuccess);
  const aggregatesFailed = aggregateQueries.some((query) => query.isError);
  const allAggregates = aggregateQueries.flatMap((query) => query.data ?? []);
  const disagreementCount = allAggregates.filter((aggregate) => aggregate.disagreement.flagged).length;

  return (
    <div className="flex flex-col gap-7">
      <section className="relative isolate overflow-hidden rounded-3xl bg-slate-950 px-6 py-7 text-white shadow-xl shadow-slate-900/10 sm:px-8 sm:py-8" aria-labelledby="overview-welcome">
        <div className="pointer-events-none absolute -right-20 -top-28 -z-10 size-80 rounded-full bg-sky-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 right-1/4 -z-10 size-64 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex flex-col gap-7 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden />
              Cycle overview
            </p>
            <h2 id="overview-welcome" className="max-w-xl text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">A thoughtful review starts with one applicant.</h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Your queue keeps the next step clear. Committee rankings and progress below are calculated from submitted human reviews.</p>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-3 md:items-end">
            <Link to="/recruitment/$cycleId/queue" params={{ cycleId }} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-sm transition hover:bg-cyan-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              {outstandingCount > 0 ? "Continue reviewing" : "Open your queue"}
              <ArrowUpRight className="size-4" aria-hidden />
            </Link>
            <span className="text-xs text-slate-400">{outstandingCount} {outstandingCount === 1 ? "review" : "reviews"} left in your queue</span>
          </div>
        </div>
      </section>

      <section aria-labelledby="cycle-totals-heading">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">At a glance</p>
            <h2 id="cycle-totals-heading" className="text-lg font-semibold tracking-tight text-slate-900">Cycle metrics</h2>
          </div>
          <span className="hidden text-xs text-slate-500 sm:block">Updates as reviews are submitted</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon={<Users className="size-4" aria-hidden />} label="Applicants" value={applicantCount} detail={candidacyCount + (candidacyCount === 1 ? " candidacy across committees" : " candidacies across committees")} tone="bg-sky-500" iconTone="bg-sky-50 text-sky-700" />
          <StatCard icon={<ClipboardCheck className="size-4" aria-hidden />} label="Assigned to you" value={assignedCount} detail={conflictedCount > 0 ? conflictedCount + " conflicted" : "No conflicts declared"} tone="bg-cyan-500" iconTone="bg-cyan-50 text-cyan-700" />
          <StatCard icon={<CheckCircle2 className="size-4" aria-hidden />} label="Completed by you" value={completedCount} detail={outstandingCount + " outstanding"} tone="bg-emerald-500" iconTone="bg-emerald-50 text-emerald-700" />
          <StatCard icon={<AlertTriangle className="size-4" aria-hidden />} label="Disagreement flags" value={aggregatesReady ? disagreementCount : "—"} detail={aggregatesFailed ? "Some committees could not be loaded" : aggregatesReady ? "Each flag includes its reason" : "Loading committee data…"} tone="bg-amber-500" iconTone="bg-amber-50 text-amber-700" />
        </div>
      </section>

      <section aria-labelledby="committee-progress-heading">
        <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Team progress</p>
            <h2 id="committee-progress-heading" className="text-lg font-semibold tracking-tight text-slate-900">Review progress by committee</h2>
          </div>
          <p className="text-sm text-slate-500">Coverage counts toward each applicant’s review minimum.</p>
        </div>
        {committeeList.length === 0 ? (
          <EmptyState title="No committees configured" description="A recruitment admin configures committees for the cycle before reviews can be assigned." />
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {committeeList.map((committee, index) => {
              const query = aggregateQueries[index];
              return (
                <Card key={committee.id} className="rounded-2xl border-slate-200 bg-white shadow-sm">
                  <CardHeader className="flex-row items-center justify-between gap-3 pb-3">
                    <CardTitle className="text-base">{committee.name}</CardTitle>
                    {query?.data ? <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{query.data.length} applicants</span> : null}
                  </CardHeader>
                  <CardContent>
                    {query === undefined || query.isPending ? <Skeleton className="h-14 w-full rounded-xl" /> : query.isError ? <ErrorState title="Could not load progress" error={query.error} /> : <CommitteeProgress aggregates={query.data ?? []} />}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <p className="rounded-xl border border-slate-200 bg-white/70 px-4 py-3 text-sm leading-6 text-slate-600">
        Every figure is a count or calculation over reviews submitted by named people. <Link to="/recruitment/$cycleId/ranking" params={{ cycleId }} className="font-medium text-sky-800 underline decoration-sky-300 underline-offset-4 hover:text-sky-950">See the ranking and review details</Link>.
      </p>
    </div>
  );
}

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  detail: string;
  tone: string;
  iconTone: string;
}

function StatCard({ icon, label, value, detail, tone, iconTone }: StatCardProps) {
  return (
    <Card className="relative overflow-hidden rounded-2xl border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md">
      <div className={cn("absolute inset-x-0 top-0 h-1", tone)} />
      <CardContent className="flex min-h-36 flex-col gap-3 px-5 py-5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</span>
          <span className={cn("grid size-8 place-items-center rounded-xl", iconTone)}>{icon}</span>
        </div>
        <span className="text-3xl font-semibold leading-none tracking-tight tabular-nums text-slate-950">{value}</span>
        <span className="text-xs leading-5 text-slate-500">{detail}</span>
      </CardContent>
    </Card>
  );
}

function CommitteeProgress({ aggregates }: { aggregates: CandidacyAggregate[] }) {
  if (aggregates.length === 0) {
    return <p className="py-2 text-sm text-slate-500">No candidacies in this committee yet.</p>;
  }

  const required = aggregates.reduce((total, item) => total + item.minimumReviews, 0);
  const done = aggregates.reduce((total, item) => total + Math.min(item.submittedCount, item.minimumReviews), 0);
  const complete = aggregates.filter((item) => item.submittedCount >= item.minimumReviews).length;
  const flagged = aggregates.filter((item) => item.disagreement.flagged).length;

  return (
    <div className="flex flex-col gap-3">
      <Progress value={done} max={required} label="Reviews submitted" />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span><strong className="font-semibold text-slate-800">{done} / {required}</strong> required reviews submitted · {percent(done, required)}%</span>
        <span>{complete} / {aggregates.length} fully reviewed{flagged > 0 ? " · " + flagged + " flagged" : ""}</span>
      </div>
    </div>
  );
}
