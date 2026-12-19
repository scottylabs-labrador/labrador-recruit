import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "react-toastify";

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
  if (row.score === null) return <span className="text-muted-foreground">Unscored</span>;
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
              Review {index + 1} · Rubric v{review.version} · {review.score.toFixed(2)}
            </strong>
            <p className="break-all font-mono text-muted-foreground">{review.reviewId}</p>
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
  const query = useRankings(cycleId, teamId);
  const [draft, setDraft] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const update = $api.useMutation("patch", ENDPOINT, {
    onSuccess: async () => {
      await query.refetch();
      setDraft(null);
      toast.success("Read target updated.");
    },
  });
  const save = $api.useMutation("post", "/cycles/{cycleId}/teams/{teamId}/rankings/snapshots", {
    onSuccess: async () => {
      await query.refetch();
      toast.success("Rankings saved. Select a saved view to revisit it.");
    },
  });
  if (query.isPending)
    return (
      <p role="status" className="mb-5">
        Loading committee rankings…
      </p>
    );
  if (query.isError || !query.data)
    return (
      <div role="alert" className="mb-5 rounded-xl border bg-white p-4">
        Rankings unavailable.{" "}
        <Button type="button" variant="outline" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </div>
    );
  const board = query.data;
  const snapshot = board.snapshots.find((item) => item.id === selected);
  const view = snapshot ?? board;
  const busy = save.isPending || update.isPending;
  const dirty = draft !== null && draft !== String(board.requiredReads);
  const complete = board.rows.length - board.remainingApplications;
  return (
    <section
      aria-labelledby="overall-rankings"
      className="mb-6 overflow-hidden rounded-2xl border bg-white shadow-sm"
    >
      <div className="bg-linear-to-r from-amber-50 via-pink-50 to-violet-100 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="overall-rankings" className="text-xl font-semibold">
              Overall rankings
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Save a snapshot to revisit the rankings as they stand now, even after more reviews
              come in.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={query.isFetching || busy}
              onClick={() => void query.refetch()}
            >
              {query.isFetching ? "Refreshing…" : "Refresh totals"}
            </Button>
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (dirty && !busy) update.mutate({ params, body: { requiredReads: Number(draft) } });
            }}
          >
            <div className="grid gap-1">
              <Label htmlFor="read-target">Required reads per application</Label>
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
                className="bg-white"
              />
            </div>
            <Button type="submit" disabled={!dirty || busy}>
              {update.isPending ? "Updating…" : "Update target"}
            </Button>
          </form>
        </div>
        <dl aria-live="polite" className="mt-4 grid grid-cols-3 gap-2 text-xs sm:text-sm">
          <div className="rounded-xl bg-white/85 p-3 text-emerald-900">
            <dt>Target met</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">
              {complete} / {board.rows.length}
            </dd>
          </div>
          <div className="rounded-xl bg-white/85 p-3 text-pink-900">
            <dt>Applications left</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">
              {board.remainingApplications}
            </dd>
          </div>
          <div className="rounded-xl bg-white/85 p-3 text-violet-900">
            <dt>Reads left</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{board.remainingReads}</dd>
          </div>
        </dl>
      </div>
      <div className="space-y-3 p-5">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid min-w-0 grow gap-1">
            <Label htmlFor="ranking-view">Ranking view</Label>
            <Select
              id="ranking-view"
              value={snapshot?.id ?? ""}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">Live rankings</option>
              {board.snapshots.map((item) => (
                <option key={item.id} value={item.id}>
                  Saved {new Date(item.savedAt).toLocaleString()} · {item.id.slice(0, 6)}
                </option>
              ))}
            </Select>
          </div>
          {!snapshot && (
            <Button
              type="button"
              disabled={busy || dirty || !board.rows.length}
              onClick={() => save.mutate({ params })}
            >
              {save.isPending ? "Saving…" : "Save snapshot"}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={!view.rows.length}
            onClick={() =>
              downloadCsv(view, `rankings-${cycleId}-${teamId}-${snapshot?.id ?? "live"}.csv`)
            }
          >
            Download CSV
          </Button>
        </div>
        {snapshot ? (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
            Saved with a target of {snapshot.requiredReads} reads. Totals above and assignments
            below stay live.
          </p>
        ) : null}
        <p className="text-sm leading-5 text-muted-foreground">
          Average of submitted rubric scores out of 100. Ties favor more reads, then a higher
          committee preference. Remaining ties share a rank. Rankings include applications still
          waiting for reads.
        </p>
        {view.rows.length === 0 ? (
          <p className="text-sm font-medium">No submitted applications yet.</p>
        ) : (
          <div className="max-h-96 overflow-auto">
            <Table aria-label="Committee rankings">
              <TableHeader>
                <TableRow>
                  {["Rank", "Applicant", "Mean score", "Reads", "Preference"].map((title) => (
                    <TableHead key={title}>{title}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.rows.map((row) => (
                  <TableRow key={row.applicationId}>
                    <TableCell className="font-semibold">
                      {row.place === null ? "Pending" : "#" + row.place}
                    </TableCell>
                    <TableCell>
                      <Link
                        to="/admin/applications/$applicationId"
                        params={{ applicationId: row.applicationId }}
                        search={filters}
                        className="font-medium underline underline-offset-4"
                      >
                        {row.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Score row={row} />
                    </TableCell>
                    <TableCell
                      className={
                        row.reads < view.requiredReads ? "text-amber-800" : "text-emerald-800"
                      }
                    >
                      {row.reads} / {view.requiredReads}
                      {row.reads < view.requiredReads ? " · Pending" : ""}
                    </TableCell>
                    <TableCell>
                      {row.preference === null ? "Unspecified" : "#" + row.preference}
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
