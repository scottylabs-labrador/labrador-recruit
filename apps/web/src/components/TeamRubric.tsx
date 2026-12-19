import { useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { $api } from "@/lib/apiClient";

const endpoint = "/cycles/{cycleId}/teams/{teamId}/rubric";
interface Props {
  cycleId: string;
  teamId: string;
  teamName: string;
}
type Row = { name: string; description: string; weight: number };
const empty: Row = { name: "", description: "", weight: 1 };

export function TeamRubric(props: Props) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded-xl border bg-card p-4">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between gap-3 text-left font-semibold"
      >
        {props.teamName} rubric
        <span aria-hidden className="text-primary">
          {expanded ? "Close" : "Manage"}
        </span>
      </button>
      <div hidden={!expanded}>{expanded ? <Editor {...props} /> : null}</div>
    </div>
  );
}

function Editor({ cycleId, teamId, teamName }: Props) {
  const params = { path: { cycleId, teamId } };
  const current = $api.useQuery("get", endpoint, { params });
  const [draft, setDraft] = useState<{ version: number; criteria: Row[] } | null>(null);
  const publish = $api.useMutation("post", endpoint, {
    onSuccess: async (data) => {
      toast.success(teamName + " rubric v" + data.version + " published.");
      await current.refetch();
      setDraft(null);
    },
  });
  if (current.isPending) return <p role="status">Loading rubric...</p>;
  if (!current.data || current.isError)
    return <p role="alert">Could not load this rubric. Refresh and try again.</p>;
  const active = current.data;
  const rows = active.locked ? active.criteria : (draft?.criteria ?? active.criteria);
  const total = rows.reduce((sum, c) => sum + c.weight, 0);
  function change(criteria: Row[]) {
    setDraft({ version: draft?.version ?? active.version, criteria });
  }
  function edit(index: number, patch: Partial<Row>) {
    change(rows.map((row, i) => (index === i ? { ...row, ...patch } : row)));
  }
  return (
    <div className="mt-4 space-y-4">
      <p className="text-sm text-muted-foreground">
        {active.version ? "Current version " + active.version : "No rubric assigned yet."}{" "}
        {active.locked
          ? "This rubric is locked because applications have opened."
          : "Publish before applications open. The rubric locks when the cycle opens."}
      </p>
      {draft && !active.locked ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              window.confirm(
                "Publish this rubric for " +
                  teamName +
                  "? You can edit it until applications open.",
              )
            )
              publish.mutate({ params, body: draft });
          }}
        >
          <fieldset className="space-y-4" disabled={publish.isPending}>
            <p className="text-sm">
              Score each criterion from 1 to 5. A weight of 2 counts twice as much as 1.
            </p>
            {rows.map((row, i) => (
              <div
                key={i}
                className="grid gap-3 rounded-xl border bg-background p-4 sm:grid-cols-[minmax(0,1fr)_8rem]"
              >
                <label className="grid gap-1 text-sm">
                  Criterion {i + 1}
                  <Input
                    required
                    maxLength={100}
                    value={row.name}
                    onChange={(e) => edit(i, { name: e.target.value })}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Weight {i + 1}
                  <Input
                    type="number"
                    min="0.001"
                    max="999.999"
                    step="0.001"
                    required
                    value={row.weight || ""}
                    onChange={(e) => edit(i, { weight: Number(e.target.value) })}
                  />
                </label>
                <label className="grid gap-1 text-sm sm:col-span-2">
                  Scoring guidance {i + 1}
                  <Textarea
                    rows={2}
                    maxLength={1000}
                    value={row.description}
                    onChange={(e) => edit(i, { description: e.target.value })}
                  />
                </label>
                <p className="text-sm">
                  {total ? Math.round((100 * row.weight) / total) : 0}% of score
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={rows.length === 1}
                  onClick={() => change(rows.filter((_, j) => i !== j))}
                >
                  Remove
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={rows.length >= 12}
                onClick={() => change([...rows, empty])}
              >
                Add criterion
              </Button>
              <Button
                type="submit"
                disabled={
                  draft.version !== active.version ||
                  rows.some((c) => !c.name.trim()) ||
                  new Set(rows.map((c) => c.name.trim().toLowerCase())).size !== rows.length
                }
              >
                Publish rubric
              </Button>
              <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
            {draft.version !== active.version ? (
              <p role="alert">The rubric changed. Cancel and reopen to edit the latest version.</p>
            ) : null}
          </fieldset>
        </form>
      ) : (
        <>
          <ul className="divide-y">
            {rows.map((c) => (
              <li className="py-2 text-sm" key={c.name}>
                <strong>{c.name}</strong> &middot; Weight {c.weight}
                <p>{c.description}</p>
              </li>
            ))}
          </ul>
          {!active.locked && (
            <Button type="button" onClick={() => change(rows.length ? rows : [empty])}>
              {active.version ? "Edit rubric" : "Create rubric"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
export function RubricList({
  cycleId,
  openings,
}: {
  cycleId: string;
  openings: { teamId: string; teamName: string; canManageRubric: boolean }[];
}) {
  const allowed = openings.filter((o) => o.canManageRubric);
  if (!allowed.length) return null;
  return (
    <section aria-label="Review rubrics" className="my-6 space-y-3">
      <h2 className="font-serif text-2xl">Review rubrics</h2>
      <p className="text-sm text-muted-foreground">
        Publish a separate scoring guide for each committee in this cycle.
      </p>
      {allowed.map((team) => (
        <TeamRubric
          key={cycleId + team.teamId}
          cycleId={cycleId}
          teamId={team.teamId}
          teamName={team.teamName}
        />
      ))}
    </section>
  );
}
