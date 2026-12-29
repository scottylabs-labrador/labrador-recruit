import { useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { $api } from "@/lib/apiClient";
import { refusalMessage } from "@/lib/queryClient";

const labels = {
  offered: "Accepted",
  waitlisted: "Waitlisted",
  rejected: "Rejected",
  pending: "Pending",
};
const actions = { offered: "Accept", waitlisted: "Waitlist", rejected: "Reject", pending: "Undo" };
const colors = {
  offered: "bg-success-subtle text-success",
  waitlisted: "bg-warning-subtle text-warning",
  rejected: "bg-danger-subtle text-danger",
  pending: "bg-muted text-foreground",
};
type Scope = { cycleId: string; teamId: string };

function Badge({ outcome }: { outcome: keyof typeof labels }) {
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-medium ${colors[outcome]}`}>
      {labels[outcome]}
    </span>
  );
}

/** Shared by the decisions list and the rankings, so both read the same live answer. */
export function useCommitteeDecisions(cycleId: string, teamId: string) {
  return $api.useQuery(
    "get",
    "/cycles/{cycleId}/teams/{teamId}/decisions",
    { params: { path: { cycleId, teamId } } },
    { gcTime: 0 },
  );
}

/** Names the other committees that accepted this applicant. The server sends nothing more. */
export function AcceptedElsewhere({ committees }: { committees: readonly string[] }) {
  if (committees.length === 0) return null;
  return (
    <span className="inline-block rounded-full bg-accent px-2 py-1 text-xs font-medium text-accent-foreground">
      Accepted by {committees.join(", ")}
    </span>
  );
}

export function CommitteeDecisions(props: Scope) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="my-4 rounded-2xl border bg-card p-5"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">Committee decisions</summary>
      {open && <DecisionRows {...props} />}
    </details>
  );
}

function DecisionRows({ cycleId, teamId }: Scope) {
  const [search, setSearch] = useState("");
  const board = useCommitteeDecisions(cycleId, teamId);
  const save = $api.useMutation(
    "patch",
    "/cycles/{cycleId}/teams/{teamId}/decisions/{applicationId}",
    {
      onSuccess: () => {
        toast.success("Decision updated.");
      },
      onError: (error) => {
        toast.error(
          refusalMessage(
            error,
            "Could not update this decision. Check the latest status and try again.",
          ),
        );
      },
      onSettled: async () => {
        await board.refetch();
      },
    },
  );
  if (board.isError) return <p role="alert">Could not load committee decisions.</p>;
  if (!board.data) return <p>Loading decisions…</p>;
  const { rows, canDecide } = board.data;
  const editable = board.data.editable && canDecide;
  if (!rows.length) return <p className="mt-3 text-sm">Nobody has applied yet.</p>;
  const filtered = rows.filter((row) =>
    row.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="mt-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status">
          {rows.filter((r) => r.outcome === "pending").length} of {rows.length} still need a
          decision
        </p>
        <Button variant="outline" onClick={() => void board.refetch()}>
          Refresh
        </Button>
      </div>
      <p className="text-muted-foreground">
        {!canDecide
          ? "This committee’s director makes these decisions. You can read them."
          : editable
            ? "Changes stay private until the Director of ScottyLabs releases all committees’ decisions together."
            : "You can make decisions while the cycle is being reviewed, until results go out."}
      </p>
      <input
        type="search"
        aria-label="Find an applicant for a decision"
        placeholder="Find an applicant"
        className="w-full rounded-lg border p-2"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {!filtered.length && <p>No matching applicants.</p>}
      <ul className="divide-y">
        {filtered.map((row) => (
          <li
            key={row.applicationId}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <strong>{row.name}</strong>
              <Badge outcome={row.outcome} />
              <AcceptedElsewhere committees={row.otherOffers} />
            </div>
            {editable && (
              <div
                role="group"
                aria-label={`Decision for ${row.name}`}
                className="flex flex-wrap gap-2"
              >
                {(["offered", "waitlisted", "rejected", "pending"] as const)
                  .filter((v) => v !== row.outcome)
                  .map((v) => (
                    <Button
                      key={v}
                      variant={v === "pending" ? "ghost" : "outline"}
                      size="sm"
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate({
                          params: { path: { cycleId, teamId, applicationId: row.applicationId } },
                          body: { outcome: v, expected: row.outcome },
                        })
                      }
                    >
                      {actions[v]}
                    </Button>
                  ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReleaseDecisions({ cycleId, name }: { cycleId: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="mt-2 rounded-2xl border bg-card p-4 text-sm"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">Send out results</summary>
      {open && <Overview cycleId={cycleId} name={name} />}
    </details>
  );
}

function Overview({ cycleId, name }: { cycleId: string; name: string }) {
  const params = { path: { cycleId } };
  const board = $api.useQuery("get", "/cycles/{cycleId}/decisions", { params }, { gcTime: 0 });
  const release = $api.useMutation("post", "/cycles/{cycleId}/decisions/release", {
    onSuccess: () => {
      toast.success("Results are now visible to applicants.");
    },
    onError: (error) => {
      toast.error(
        refusalMessage(error, "Release failed. Refresh and check all committees have finished."),
      );
    },
    onSettled: async () => {
      await board.refetch();
    },
  });
  if (board.isError) return <p role="alert">Could not load decisions.</p>;
  if (!board.data) return <p>Loading…</p>;
  const { released, editable, rows } = board.data;
  const pending = rows.reduce((sum, r) => sum + r.pending, 0);
  const count = rows.reduce((sum, r) => sum + r.pending + r.offered + r.waitlisted + r.rejected, 0);
  return (
    <div className="mt-4 space-y-3">
      <p role="status">
        {released
          ? "Released to applicants"
          : !editable
            ? "Results can go out once reviews have started and every decision is made."
            : !count
              ? "No submitted applications."
              : pending
                ? `${pending} of ${count} applications still need decisions.`
                : "All committees are ready."}
      </p>
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.committee} className="py-2">
            <strong>{r.committee}</strong>
            <p className="text-muted-foreground">
              {r.offered} accepted · {r.waitlisted} waitlisted · {r.rejected} rejected · {r.pending}{" "}
              pending
            </p>
          </li>
        ))}
      </ul>
      {!released && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void board.refetch()}>
            Refresh
          </Button>
          <Button
            disabled={!editable || !!pending || !count || release.isPending}
            onClick={() => {
              if (
                window.confirm(
                  `Release all ${count} decisions for ${name}? All applicants will see their results in Recruit immediately. This cannot be undone.`,
                )
              )
                release.mutate({ params });
            }}
          >
            Release all decisions
          </Button>
        </div>
      )}
    </div>
  );
}

export function ApplicantResults() {
  const results = $api.useQuery("get", "/me/decisions", {}, { gcTime: 0 });
  if (results.isError)
    return (
      <p role="alert">
        We couldn’t load your results.{" "}
        <Button variant="link" onClick={() => void results.refetch()}>
          Try again
        </Button>
      </p>
    );
  if (!results.data?.length) return null;
  return (
    <section className="my-5 rounded-2xl border bg-card p-5">
      <h2 className="text-lg font-semibold">Your decisions</h2>
      <ul className="mt-3 divide-y">
        {results.data.map((row) => (
          <li
            key={row.applicationId}
            className="flex flex-wrap items-center justify-between gap-2 py-3"
          >
            <div>
              <strong>{row.committee}</strong>
              <p className="text-sm text-muted-foreground">{row.cycle}</p>
            </div>
            <Badge outcome={row.outcome} />
          </li>
        ))}
      </ul>
    </section>
  );
}
