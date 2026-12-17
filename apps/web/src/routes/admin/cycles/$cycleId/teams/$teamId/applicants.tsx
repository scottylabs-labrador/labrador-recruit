import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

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
import { cn } from "@/lib/utils";

type ApplicantSearch = {
  search?: string;
  status?: string;
  sort?: "submittedAt" | "reviewProgress";
  direction?: "asc" | "desc";
};

export const Route = createFileRoute("/admin/cycles/$cycleId/teams/$teamId/applicants")({
  validateSearch: (search: Record<string, unknown>): ApplicantSearch => ({
    search: typeof search.search === "string" ? search.search : undefined,
    status: typeof search.status === "string" ? search.status : undefined,
    sort: search.sort === "reviewProgress" ? "reviewProgress" : "submittedAt",
    direction: search.direction === "asc" ? "asc" : "desc",
  }),
  component: ApplicantListPage,
});

function ApplicantListPage() {
  const { cycleId, teamId } = Route.useParams();
  const filters = Route.useSearch();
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

  function setFilters(next: Partial<ApplicantSearch>) {
    void navigate({ search: (previous) => ({ ...previous, ...next }) });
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

      <form
        className="mb-5 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-[minmax(220px,1fr)_190px_190px_auto] sm:items-end"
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
            <option value="reviewProgress">Review progress</option>
          </Select>
        </div>
        <Button type="submit">Search</Button>
      </form>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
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
                <TableHead>Review progress</TableHead>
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
                      : `${applicant.completedReviews} / ${applicant.assignedReviewers} reviews`}
                  </TableCell>
                  <TableCell>
                    {applicant.assignedReviewerNames === null
                      ? "Director-only"
                      : applicant.assignedReviewerNames.length > 0
                        ? applicant.assignedReviewerNames.join(", ")
                        : "None"}
                  </TableCell>
                  <TableCell className="text-right">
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
