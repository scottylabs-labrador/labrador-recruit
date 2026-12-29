import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";

import { CommitteeRankings } from "@/components/CommitteeRankings";
import { CommitteeDecisions } from "@/components/Decisions.tsx";
import { DistributeReviews } from "@/components/DistributeReviews.tsx";
import { TeamRubric } from "@/components/TeamRubric";
import { Badge } from "@/components/ui/badge.tsx";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import { Input, Label, Select } from "@/components/ui/field.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { $api } from "@/lib/apiClient";
import { absenceIsNormal } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

const filtersSchema = z.object({
  search: z.string().optional().catch(undefined),
  status: z.string().optional().catch(undefined),
  sort: z.enum(["submittedAt", "reviewProgress"]).optional().catch("submittedAt"),
  direction: z.enum(["asc", "desc"]).optional().catch("desc"),
});
type ApplicantSearch = z.infer<typeof filtersSchema>;

export const Route = createFileRoute("/admin/cycles/$cycleId/teams/$teamId/applicants")({
  validateSearch: filtersSchema,
  component: ApplicantListPage,
});

function ApplicantListPage() {
  const { cycleId, teamId } = Route.useParams();
  const openings = $api.useQuery(
    "get",
    "/admin/cycles/{cycleId}/openings",
    { params: { path: { cycleId } } },
    absenceIsNormal,
  );
  const opening = openings.data?.find((row) => row.teamId === teamId);
  // The committee's own director manages. The Director of ScottyLabs reads.
  const canManage = opening?.canManageApplicants === true;
  const canRead = opening?.canReadApplicants === true;
  const board = $api.useQuery(
    "get",
    "/admin/cycles/{cycleId}/teams/{teamId}/board-reviewers",
    { params: { path: { cycleId, teamId } } },
    { enabled: canManage },
  );
  const filters = filtersSchema.parse(Route.useSearch());
  const navigate = useNavigate({ from: Route.fullPath });
  const [search, setSearch] = useState(filters.search ?? "");
  const applicants = $api.useQuery("get", "/cycles/{cycleId}/teams/{teamId}/applications", {
    params: {
      path: { cycleId, teamId },
      query: {
        search: filters.search,
        status: filters.status,
        sort: filters.sort,
        direction: filters.direction,
      },
    },
  });

  const rubric = $api.useQuery(
    "get",
    "/cycles/{cycleId}/teams/{teamId}/rubric",
    { params: { path: { cycleId, teamId } } },
    { enabled: applicants.isSuccess },
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = applicants.data?.find((item) => item.applicationId === selectedId);
  const assign = $api.useMutation(
    "post",
    "/cycles/{cycleId}/teams/{teamId}/applications/{applicationId}/reviewers",
    {
      onSuccess: () => {
        setSelectedId(null);
        void applicants.refetch();
      },
    },
  );

  function setFilters(next: Partial<ApplicantSearch>) {
    void navigate({
      to: "/admin/cycles/$cycleId/teams/$teamId/applicants",
      params: { cycleId, teamId },
      search: { ...filters, ...next },
    });
  }

  if (applicants.isPending) {
    return (
      <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="mt-6 h-14 w-full" />
        <Skeleton className="mt-3 h-64 w-full" />
      </main>
    );
  }

  if (applicants.isError) {
    return (
      <main className="mx-auto max-w-3xl px-5 py-12">
        <h1 className="text-xl font-semibold">Applicants unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          The request failed or your account does not have director access to this committee's
          applicants.
        </p>
        <Button className="mt-4" variant="outline" onClick={() => void applicants.refetch()}>
          Try again
        </Button>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
            ScottyLabs Recruit / Committee
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Applicants</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Search and sort submitted applications. Your filters stay in the URL when you open a
            record.
          </p>
        </div>
        <Link
          to="/admin/cycles/$cycleId/forms"
          params={{ cycleId }}
          className={cn(buttonVariants({ variant: "outline" }))}
        >
          Back to cycle forms
        </Link>
      </header>
      {canRead && !canManage ? (
        <p className="mb-5 rounded-xl bg-accent p-4 text-sm leading-6">
          You can read everything here as the Director of ScottyLabs. {opening.teamName}’s own
          director assigns reviewers and makes the decisions.
        </p>
      ) : null}
      {canRead && (
        <CommitteeRankings
          key={"rankings" + cycleId + teamId}
          cycleId={cycleId}
          teamId={teamId}
          filters={filters}
        />
      )}
      {canRead && (
        <CommitteeDecisions
          key={"decisions" + cycleId + teamId}
          cycleId={cycleId}
          teamId={teamId}
        />
      )}
      <div className="mb-5">
        <TeamRubric
          key={"rubric" + cycleId + teamId}
          cycleId={cycleId}
          teamId={teamId}
          teamName="Committee"
        />
      </div>

      <h2 className="mb-3 text-xl font-semibold">Reviewer assignments</h2>
      {canManage && (
        <DistributeReviews
          key={"matching" + cycleId + teamId}
          cycleId={cycleId}
          teamId={teamId}
          onAssigned={() => void applicants.refetch()}
        />
      )}
      <form
        className="mb-5 grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:grid-cols-[minmax(220px,1fr)_190px_190px_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          setFilters({ search: search.trim() || undefined });
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="applicant-search">Search by name</Label>
          <Input
            id="applicant-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Start typing a name"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="applicant-status">Application status</Label>
          <Select
            id="applicant-status"
            value={filters.status ?? "all"}
            onChange={(event) =>
              setFilters({ status: event.target.value === "all" ? undefined : event.target.value })
            }
          >
            <option value="all">All submitted</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">In review</option>
            <option value="shortlisted">Shortlisted</option>
            <option value="interview">Interview</option>
            <option value="decided">Decision recorded</option>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="applicant-sort">Sort by</Label>
          <Select
            id="applicant-sort"
            value={filters.sort ?? "submittedAt"}
            onChange={(event) =>
              setFilters({ sort: event.target.value as ApplicantSearch["sort"] })
            }
          >
            <option value="submittedAt">Submission date</option>
            <option value="reviewProgress">Assignment progress</option>
          </Select>
        </div>
        <Button type="submit">Search</Button>
      </form>

      {selected && (
        <form
          className="mb-5 grid gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const reviewerId = fields.get("reviewerId");
            if (typeof reviewerId !== "string" || !rubric.data?.version) return;
            assign.mutate({
              params: { path: { cycleId, teamId, applicationId: selected.applicationId } },
              body: {
                reviewerId: reviewerId.trim(),
                criteria: [],
              },
            });
          }}
          key={selected.applicationId}
        >
          <div>
            <h2 className="font-semibold">Assign a reviewer for {selected.applicantName}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              This grants reviewer access for this committee and cycle. Reviewers can read their
              assigned applications after signing in.
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="reviewer-id">Reviewer Andrew ID</Label>
            <Input
              list="board-members"
              id="reviewer-id"
              name="reviewerId"
              required
              maxLength={100}
              placeholder="Enter the ID of someone who has signed in"
            />
            {board.data?.length ? (
              <>
                <datalist id="board-members">
                  {board.data.map((row) => (
                    <option key={row.andrewId} value={row.andrewId}>
                      {row.name}
                    </option>
                  ))}
                </datalist>
                <p className="text-xs text-muted-foreground">
                  Choose a Senior Advisory Board reviewer or enter another Andrew ID.
                </p>
              </>
            ) : null}
          </div>
          <div className="grid gap-2">
            <p className="text-sm">
              {rubric.data?.version
                ? "Rubric v" +
                  rubric.data.version +
                  " applies to new reviews: " +
                  rubric.data.criteria.map((c) => c.name).join(", ")
                : "This committee needs a published rubric before reviews can be assigned."}
            </p>
          </div>
          {assign.isError && (
            <p role="alert" className="text-sm text-danger">
              {assignmentMessage(assign.error)}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={assign.isPending || !rubric.data?.version}>
              {assign.isPending ? "Assigning..." : "Confirm assignment"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={assign.isPending}
              onClick={() => setSelectedId(null)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {assign.isSuccess && (
        <p role="status" className="mb-4 text-sm text-success">
          Reviewer assigned. The application is now in their review queue.
        </p>
      )}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        {applicants.data.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <h2 className="font-semibold">No applications match these filters</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Clear the search or choose another status to see more applicants.
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Applicant</TableHead>
                <TableHead>Submitted</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Assignment progress</TableHead>
                <TableHead>Assigned reviewers</TableHead>
                <TableHead>
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {applicants.data.map((applicant) => (
                <TableRow key={applicant.applicationId}>
                  <TableCell className="font-medium">{applicant.applicantName}</TableCell>
                  <TableCell>
                    {applicant.submittedAt
                      ? new Date(applicant.submittedAt).toLocaleDateString()
                      : "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{humanStatus(applicant.status)}</Badge>
                  </TableCell>
                  <TableCell>
                    {applicant.completedReviews === null || applicant.assignedReviewers === null
                      ? "Director-only"
                      : `${applicant.completedReviews} / ${applicant.assignedReviewers} assigned reviews`}
                  </TableCell>
                  <TableCell>
                    {applicant.assignedReviewerNames === null
                      ? "Director-only"
                      : applicant.assignedReviewerNames.length > 0
                        ? applicant.assignedReviewerNames.join(", ")
                        : "None"}
                  </TableCell>
                  <TableCell className="text-right">
                    {canManage && ["submitted", "under_review"].includes(applicant.status) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mr-2"
                        disabled={assign.isPending}
                        onClick={() => {
                          assign.reset();
                          setSelectedId(applicant.applicationId);
                          requestAnimationFrame(() =>
                            document.getElementById("reviewer-id")?.focus(),
                          );
                        }}
                      >
                        Assign reviewer
                      </Button>
                    )}

                    <Link
                      to="/admin/applications/$applicationId"
                      params={{ applicationId: applicant.applicationId }}
                      search={{ ...filters }}
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                    >
                      Open application
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </main>
  );
}

function humanStatus(status: string): string {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function assignmentMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string")
    return error.message;
  return "Check the Andrew ID, application status and your committee permissions, then try again.";
}
