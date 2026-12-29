import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "react-toastify";

import { AcceptedElsewhere, useCommitteeDecisions } from "@/components/Decisions";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { $api } from "@/lib/apiClient";

const ENDPOINT = "/cycles/{cycleId}/teams/{teamId}/rankings";
interface Props {
  cycleId: string;
  teamId: string;
  filters: {
    search?: string;
    status?: string;
    sort?: "submittedAt" | "reviewProgress";
    direction?: "asc" | "desc";
  };
}

function useRankings(cycleId: string, teamId: string) {
  return $api.useQuery(
    "get",
    ENDPOINT,
    { params: { path: { cycleId, teamId } } },
    {
      refetchOnWindowFocus: false,
      gcTime: 0,
    },
  );
}
type Board = NonNullable<ReturnType<typeof useRankings>["data"]>;
type RankRow = Board["rows"][number];

function csvField(value: string | number | null) {
  const raw = String(value ?? "");
  // Applicant names can contain spreadsheet formulas, including after leading whitespace.
  const safe = /^\s*[=+@-]/u.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function downloadCsv(view: Pick<Board, "rows" | "requiredReads">, filename: string) {
  const lines = [
    [
      "Rank",
      "Applicant",
      "Application ID",
      "Score out of 100",
      "Reads",
      "Required reads",
      "Remaining reads",
      "Preference",
    ],
    ...view.rows.map((row) => [
      row.place,
      row.name,
      row.applicationId,
      row.score,
      row.reads,
      view.requiredReads,
      Math.max(0, view.requiredReads - row.reads),
      row.preference,
    ]),
  ];
  const csv = lines.map((line) => line.map(csvField).join(",")).join("\r\n");
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Score({ row }: { row: RankRow }) {
  if (row.score === null) return <span className="text-muted-foreground">No reviews yet</span>;
  return (
    <details className="max-w-xs whitespace-normal">
      <summary className="font-semibold text-primary tabular-nums">
        Score {row.score.toFixed(2)}
      </summary>
      <div className="mt-2 space-y-3 rounded-lg bg-muted p-3 text-xs leading-5">
        <p>
          Each criterion earns 100 × (score − minimum) ÷ (maximum − minimum) × weight ÷ total
          weight. Round each contribution to two decimals, add them, then average the reviews.
        </p>
        {row.contributions.map((review, index) => (
          <div key={review.reviewId}>
            <strong>
              Review {index + 1}: {review.score.toFixed(2)}
            </strong>
            {review.criteria.map((criterion, i) => (
              <p key={i}>
                {criterion.name} · {criterion.score} on {criterion.min}–{criterion.max} · weight{" "}
                {criterion.weight}
              </p>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}

export function CommitteeRankings({ cycleId, teamId, filters }: Props) {
  const params = { path: { cycleId, teamId } };
  const queries = useQueryClient();
  const query = useRankings(cycleId, teamId);
  const decisions = useCommitteeDecisions(cycleId, teamId);
  const [draft, setDraft] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const update = $api.useMutation("patch", ENDPOINT, {
    onSuccess: async () => {
      await query.refetch();
      setDraft(null);
      toast.success("Saved.");
      // "Assign reviewers" on the same page edits this number too.
      void queries.invalidateQueries({
        queryKey: ["get", "/cycles/{cycleId}/teams/{teamId}/matching"],
      });
    },
  });
  const save = $api.useMutation("post", "/cycles/{cycleId}/teams/{teamId}/rankings/snapshots", {
    onSuccess: async () => {
      await query.refetch();
      toast.success("Copy saved. Pick it under “Which ranking” to see it again.");
    },
  });
  if (query.isPending)
    return (
      <p role="status" className="mb-5">
        Loading the ranking…
      </p>
    );
  if (query.isError || !query.data)
    return (
      <div role="alert" className="mb-5 rounded-xl border bg-card p-4">
        The ranking didn’t load.{" "}
        <Button type="button" variant="outline" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  const board = query.data;
  const snapshot = board.snapshots.find((item) => item.id === selected);
  const view = snapshot ?? board;
  // Live only. A saved view is a record of scores, and an acceptance can still be undone.
  const acceptedElsewhere = new Map(
    snapshot ? [] : decisions.data?.rows.map((row) => [row.applicationId, row.otherOffers]),
  );
  const busy = save.isPending || update.isPending;
  const dirty = draft !== null && draft !== String(board.requiredReads);
  const complete = board.rows.length - board.remainingApplications;
  return (
    <section
      aria-labelledby="overall-rankings"
      className="mb-6 overflow-hidden rounded-2xl border bg-card shadow-sm"
    >
      <div className="bg-muted p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="overall-rankings" className="text-xl font-semibold">
              Ranking
            </h2>
            <p className="mt-1 mb-3 max-w-[56ch] text-sm leading-6 text-muted-foreground">
              Highest average score first. It’s here to help you compare. It never accepts or
              rejects anyone.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={query.isFetching || busy}
              onClick={() => void Promise.all([query.refetch(), decisions.refetch()])}
            >
              {query.isFetching ? "Refreshing…" : "Refresh"}
            </Button>
          </div>
          {board.editable ? (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (dirty && !busy)
                  update.mutate({ params, body: { requiredReads: Number(draft) } });
              }}
            >
              <div className="grid gap-1">
                <Label htmlFor="read-target">Reviews each application needs</Label>
                <Input
                  id="read-target"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  required
                  disabled={busy}
                  value={draft ?? board.requiredReads}
                  onChange={(event) => setDraft(event.target.value)}
                  className="bg-card"
                />
              </div>
              <Button type="submit" disabled={!dirty || busy}>
                {update.isPending ? "Saving…" : "Save"}
              </Button>
            </form>
          ) : null}
        </div>
        <dl aria-live="polite" className="mt-4 grid grid-cols-3 gap-2 text-xs sm:text-sm">
          <div className="rounded-xl bg-card p-3 text-success">
            <dt>Fully reviewed</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">
              {complete} of {board.rows.length}
            </dd>
          </div>
          <div className="rounded-xl bg-card p-3">
            <dt>Still need reviews</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">
              {board.remainingApplications}
            </dd>
          </div>
          <div className="rounded-xl bg-card p-3">
            <dt>Reviews to go</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{board.remainingReads}</dd>
          </div>
        </dl>
      </div>
      <div className="space-y-3 p-5">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid min-w-0 grow gap-1">
            <Label htmlFor="ranking-view">Which ranking</Label>
            <Select
              id="ranking-view"
              value={snapshot?.id ?? ""}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">The ranking right now</option>
              {board.snapshots.map((item) => (
                <option key={item.id} value={item.id}>
                  Copy saved {new Date(item.savedAt).toLocaleString()}
                </option>
              ))}
            </Select>
          </div>
          {!snapshot && board.editable && (
            <Button
              type="button"
              disabled={busy || dirty || !board.rows.length}
              onClick={() => save.mutate({ params })}
            >
              {save.isPending ? "Saving…" : "Save a copy"}
            </Button>
          )}
          {board.editable ? (
            <Button
              type="button"
              variant="outline"
              disabled={!view.rows.length}
              onClick={() =>
                downloadCsv(view, `rankings-${cycleId}-${teamId}-${snapshot?.id ?? "live"}.csv`)
              }
            >
              Download as a spreadsheet
            </Button>
          ) : null}
        </div>
        {snapshot ? (
          <p className="rounded-xl bg-warning-subtle p-3 text-sm text-warning">
            This is a saved copy, from when each application needed {snapshot.requiredReads}{" "}
            reviews. The numbers above are today’s.
          </p>
        ) : null}
        <p className="text-sm leading-5 text-muted-foreground">
          Scores are out of 100. If two applicants tie, the one with more reviews comes first, then
          the one who ranked this committee higher. Anyone still tied shares a place. Applications
          still waiting for reviews are included, so places can change.
        </p>
        {!snapshot && decisions.isError ? (
          <p role="alert" className="text-sm text-danger">
            Could not check whether other committees accepted these applicants. Refresh to try
            again.
          </p>
        ) : null}
        {view.rows.length === 0 ? (
          <p className="text-sm font-medium">Nobody has applied yet.</p>
        ) : (
          <div className="max-h-[40rem] overflow-auto">
            <Table aria-label="Committee rankings">
              <TableHeader>
                <TableRow>
                  {["Place", "Applicant", "Average score", "Reviews", "Their choice"].map(
                    (title) => (
                      <TableHead key={title}>{title}</TableHead>
                    ),
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.rows.map((row) => (
                  <TableRow key={row.applicationId}>
                    <TableCell className="font-semibold">
                      {row.place === null ? "Not yet" : "#" + row.place}
                    </TableCell>
                    <TableCell>
                      <Link
                        to="/admin/applications/$applicationId"
                        params={{ applicationId: row.applicationId }}
                        search={filters}
                        className="font-medium underline underline-offset-4"
                      >
                        {row.name}
                      </Link>{" "}
                      <AcceptedElsewhere
                        committees={acceptedElsewhere.get(row.applicationId) ?? []}
                      />
                    </TableCell>
                    <TableCell>
                      <Score row={row} />
                    </TableCell>
                    <TableCell
                      className={row.reads < view.requiredReads ? "text-warning" : "text-success"}
                    >
                      {row.reads} of {view.requiredReads}
                    </TableCell>
                    <TableCell>
                      {row.preference === null ? "Didn’t say" : "#" + row.preference}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </section>
  );
}
