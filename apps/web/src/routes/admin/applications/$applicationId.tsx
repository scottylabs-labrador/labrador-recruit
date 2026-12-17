import { createFileRoute, Link } from "@tanstack/react-router";

import { DynamicFormRenderer } from "@/components/forms";
import { Badge } from "@/components/ui/badge.tsx";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { cn } from "@/lib/utils";

type ApplicantSearch = {
  search?: string;
  status?: string;
  sort?: "submittedAt" | "reviewProgress";
  direction?: "asc" | "desc";
};

export const Route = createFileRoute("/admin/applications/$applicationId")({
  validateSearch: (search: Record<string, unknown>): ApplicantSearch => ({
    search: typeof search.search === "string" ? search.search : undefined,
    status: typeof search.status === "string" ? search.status : undefined,
    sort: search.sort === "reviewProgress" ? "reviewProgress" : "submittedAt",
    direction: search.direction === "asc" ? "asc" : "desc",
  }),
  component: StaffApplicationPage,
});

function StaffApplicationPage() {
  const { applicationId } = Route.useParams();
  const filters = Route.useSearch();
  const detail = $api.useQuery("get", "/applications/{applicationId}", {
    params: { path: { applicationId } },
  });

  if (detail.isPending) {
    return (
      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="mt-6 h-40 w-full" />
        <Skeleton className="mt-4 h-72 w-full" />
      </main>
    );
  }

  if (detail.isError) {
    return (
      <main className="mx-auto max-w-3xl px-5 py-12">
        <h1 className="text-xl font-semibold">Application unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          This application may not exist, may belong to another committee, or may not be assigned to
          your reviewer account.
        </p>
      </main>
    );
  }

  const application = detail.data;

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-slate-50">
      <div className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8 sm:py-10">
        <Link
          to="/admin/cycles/$cycleId/teams/$teamId/applicants"
          params={{ cycleId: application.cycleId, teamId: application.teamId }}
          search={{ ...filters }}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          Back to applicants
        </Link>

        <header className="mt-5 rounded-3xl bg-slate-950 px-6 py-7 text-white shadow-lg shadow-slate-950/10 sm:px-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">
            {application.teamName} · {application.cycleName}
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {application.applicantName}
              </h1>
              <p className="mt-2 text-sm text-slate-300">
                Submitted{" "}
                {application.submittedAt
                  ? new Date(application.submittedAt).toLocaleString()
                  : "date unavailable"}
              </p>
            </div>
            <Badge className="w-fit border-cyan-300/30 bg-cyan-300/10 text-cyan-100">
              {humanStatus(application.status)}
            </Badge>
          </div>
        </header>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section aria-labelledby="submitted-material-heading" className="space-y-5">
            <h2 id="submitted-material-heading" className="sr-only">
              Applicant-submitted material
            </h2>
            <ResponseCard title="Shared application" response={application.commonResponse} />
            <ResponseCard
              title={`${application.teamName} application`}
              response={application.committeeResponse}
            />
          </section>

          <aside aria-labelledby="evaluation-heading">
            <Card className="rounded-2xl border-amber-200 bg-amber-50/70 shadow-sm">
              <CardHeader>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-800">
                  Staff only
                </p>
                <CardTitle id="evaluation-heading">Internal evaluation</CardTitle>
                <CardDescription>
                  Reviewer assignment and progress for this application.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {application.reviewerAssignments === null ? (
                  <p className="text-sm text-amber-950/70">
                    Reviewer assignment details are visible to committee directors.
                  </p>
                ) : application.reviewerAssignments.length === 0 ? (
                  <p className="text-sm text-amber-950/70">No reviewers have been assigned yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {application.reviewerAssignments.map((reviewer, index) => (
                      <li
                        key={`${reviewer.reviewerName}-${index}`}
                        className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white/80 px-3 py-2"
                      >
                        <span className="text-sm font-medium">{reviewer.reviewerName}</span>
                        <Badge variant={reviewer.status === "cancelled" ? "muted" : "outline"}>
                          {humanStatus(reviewer.status)}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-4 border-t border-amber-200 pt-3 text-xs leading-5 text-amber-950/70">
                  Peer review scores and comments are not shown in this application view.
                </p>
              </CardContent>
            </Card>
          </aside>
        </div>
      </div>
    </main>
  );
}

function ResponseCard({
  title,
  response,
}: {
  title: string;
  response: {
    title: string;
    questions: import("@recruit/common").QuestionDefinition[];
    answers: import("@recruit/common").AnswerMap;
  } | null;
}) {
  return (
    <Card className="rounded-2xl border-slate-200 shadow-sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {response?.title ?? "No submitted response is available."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {response ? (
          <DynamicFormRenderer
            questions={response.questions}
            answers={response.answers}
            mode="readonly"
          />
        ) : (
          <p className="text-sm text-muted-foreground">No submitted answers.</p>
        )}
      </CardContent>
    </Card>
  );
}

function humanStatus(status: string): string {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
