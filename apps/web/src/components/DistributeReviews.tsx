import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { formatTimestamp } from "@/lib/formatDate.ts";
import { refusalMessage } from "@/lib/queryClient";

interface Props {
  cycleId: string;
  teamId: string;
  onAssigned: () => void;
}

interface Policy {
  pools: { label: string; reviewerIds: string[] }[];
  atLeastFrom: { pool: string; count: number }[];
  keepApart: string[][];
  maxPerReviewer: number | null;
  dueAt: string | null;
}

interface Group {
  key: number;
  label: string;
  ids: string;
  atLeast: string;
}

const splitIds = (text: string) => text.split(/[,;\s]+/).filter(Boolean);
const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** An ISO instant as a `datetime-local` value in the viewer's own time zone. */
function toLocalInput(iso: string | null) {
  if (iso === null) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/**
 * Where a committee director says who reads what (ADR 0012).
 *
 * The rules are saved for the committee, so nobody retypes a list. Nothing is
 * assigned until the director has seen the preview and confirmed it.
 */
export function DistributeReviews(props: Props) {
  const { cycleId, teamId } = props;
  const saved = $api.useQuery("get", "/cycles/{cycleId}/teams/{teamId}/matching", {
    params: { path: { cycleId, teamId } },
  });
  return (
    <details className="mb-5 rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-semibold">Assign reviewers</summary>
      {saved.isPending ? (
        <Skeleton className="mt-4 h-24 w-full" />
      ) : saved.data === undefined ? (
        <p role="alert" className="mt-4 text-sm">
          Your reviewer settings didn’t load. Refresh the page to try again.
        </p>
      ) : (
        <MatchingForm {...props} initial={saved.data} />
      )}
    </details>
  );
}

function MatchingForm({
  cycleId,
  teamId,
  onAssigned,
  initial,
}: Props & { initial: { reads: number; policy: Policy; reviewClosesAt: string | null } }) {
  const params = { path: { cycleId, teamId } };
  const [reads, setReads] = useState(String(initial.reads));
  const [groups, setGroups] = useState<Group[]>(() =>
    (initial.policy.pools.length > 0
      ? initial.policy.pools
      : [{ label: "Reviewers", reviewerIds: [] }]
    ).map((pool, key) => ({
      key,
      label: pool.label,
      ids: pool.reviewerIds.join(", "),
      atLeast: String(
        initial.policy.atLeastFrom.find((rule) => rule.pool === pool.label)?.count ?? "",
      ),
    })),
  );
  const [pairs, setPairs] = useState(initial.policy.keepApart);
  const [pairA, setPairA] = useState("");
  const [pairB, setPairB] = useState("");
  const [most, setMost] = useState(String(initial.policy.maxPerReviewer ?? ""));
  const [due, setDue] = useState(toLocalInput(initial.policy.dueAt));

  // The ranking on the same page edits this number too, so follow it when it changes there.
  const [savedReads, setSavedReads] = useState(initial.reads);
  if (savedReads !== initial.reads) {
    setSavedReads(initial.reads);
    setReads(String(initial.reads));
  }

  const queries = useQueryClient();
  const save = $api.useMutation("put", "/cycles/{cycleId}/teams/{teamId}/matching", {
    onSuccess: () =>
      queries.invalidateQueries({ queryKey: ["get", "/cycles/{cycleId}/teams/{teamId}/rankings"] }),
    // The message is shown beside the button instead of in a toast.
    onError: () => undefined,
  });
  const assign = $api.useMutation("post", "/cycles/{cycleId}/teams/{teamId}/distribution", {
    onError: () => undefined,
    onSuccess: (result) => {
      if (result.applied) onAssigned();
    },
  });
  const busy = save.isPending || assign.isPending;
  const plan = assign.data;
  const error: unknown = save.error ?? assign.error;
  const everyone = [...new Set(groups.flatMap((group) => splitIds(group.ids.toLowerCase())))];

  /** Any edit makes the preview on screen out of date, so it goes away. */
  function edit(change: () => void) {
    change();
    save.reset();
    assign.reset();
  }
  const editGroup = (key: number, change: Partial<Group>) =>
    edit(() => setGroups(groups.map((g) => (g.key === key ? { ...g, ...change } : g))));

  async function preview() {
    assign.reset();
    try {
      await save.mutateAsync({
        params,
        body: {
          reads: Number(reads),
          policy: {
            pools: groups.map((g) => ({ label: g.label.trim(), reviewerIds: splitIds(g.ids) })),
            atLeastFrom: groups
              .filter((g) => Number(g.atLeast) > 0)
              .map((g) => ({ pool: g.label.trim(), count: Number(g.atLeast) })),
            keepApart: pairs,
            maxPerReviewer: most === "" ? null : Number(most),
            dueAt: due === "" ? null : new Date(due).toISOString(),
          },
        },
      });
      await assign.mutateAsync({ params, body: {} });
    } catch {
      // Shown below from the mutation's own error state.
    }
  }

  return (
    <form
      className="mt-4 grid gap-5 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        void preview();
      }}
    >
      <p className="leading-6 text-muted-foreground">
        Choose who reads and how many people read each application. We share the work out evenly and
        never give anyone their own application. You’ll see the plan before anything is assigned.
      </p>

      <fieldset disabled={busy} className="grid gap-5">
        <div className="grid gap-1.5 sm:max-w-xs">
          <Label htmlFor="matching-reads">People who read each application</Label>
          <Input
            id="matching-reads"
            type="number"
            min={0}
            max={100}
            required
            value={reads}
            onChange={(e) => edit(() => setReads(e.target.value))}
          />
          <FieldHint>Each person reads alone and can’t see anyone else’s review.</FieldHint>
        </div>

        <div className="grid gap-3">
          <h3 className="font-semibold">Reviewers</h3>
          {groups.map((group, i) => (
            <div key={group.key} className="grid gap-3 rounded-lg border p-3">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                <div className="grid gap-1.5">
                  <Label htmlFor={`group-name-${group.key}`}>Group name</Label>
                  <Input
                    id={`group-name-${group.key}`}
                    required
                    maxLength={40}
                    value={group.label}
                    onChange={(e) => editGroup(group.key, { label: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={`group-least-${group.key}`}>
                    At least this many on every application
                  </Label>
                  <Input
                    id={`group-least-${group.key}`}
                    type="number"
                    min={0}
                    placeholder="No minimum"
                    value={group.atLeast}
                    onChange={(e) => editGroup(group.key, { atLeast: e.target.value })}
                  />
                </div>
                {groups.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Remove group ${group.label || i + 1}`}
                    onClick={() => edit(() => setGroups(groups.filter((g) => g !== group)))}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`group-ids-${group.key}`}>Andrew IDs</Label>
                <Textarea
                  id={`group-ids-${group.key}`}
                  rows={2}
                  placeholder="achen, bpatel, clopez"
                  value={group.ids}
                  onChange={(e) => editGroup(group.key, { ids: e.target.value })}
                />
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                edit(() =>
                  setGroups([
                    ...groups,
                    {
                      key: Math.max(...groups.map((g) => g.key)) + 1,
                      label: "",
                      ids: "",
                      atLeast: "",
                    },
                  ]),
                )
              }
            >
              Add another group
            </Button>
            <FieldHint>
              Use groups to mix people, such as “Returning” and “New”. Reviewers don’t see them.
            </FieldHint>
          </div>
        </div>

        <details
          className="rounded-lg border p-3"
          open={pairs.length > 0 || most !== "" || due !== "" || undefined}
        >
          <summary className="cursor-pointer font-medium">More options</summary>
          <div className="mt-3 grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="matching-most">Most applications per reviewer</Label>
                <Input
                  id="matching-most"
                  type="number"
                  min={1}
                  placeholder="No limit"
                  value={most}
                  onChange={(e) => edit(() => setMost(e.target.value))}
                />
                <FieldHint>Counts what they already have.</FieldHint>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="matching-due">Ask reviewers to finish by</Label>
                <Input
                  id="matching-due"
                  type="datetime-local"
                  value={due}
                  onChange={(e) => edit(() => setDue(e.target.value))}
                />
                <FieldHint>
                  A reminder for reviewers.
                  {initial.reviewClosesAt === null
                    ? null
                    : ` Reviews close ${formatTimestamp(initial.reviewClosesAt)}.`}
                </FieldHint>
              </div>
            </div>
            <div className="grid gap-2">
              <p className="font-medium">Never on the same application</p>
              {pairs.length === 0 ? null : (
                <ul className="grid gap-1">
                  {pairs.map((pair) => (
                    <li key={pair.join(" ")} className="flex items-center gap-2">
                      {pair.join(" and ")}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Stop keeping ${pair.join(" and ")} apart`}
                        onClick={() => edit(() => setPairs(pairs.filter((p) => p !== pair)))}
                      >
                        Remove
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <datalist id="matching-people">
                {everyone.map((id) => (
                  <option key={id} value={id} />
                ))}
              </datalist>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="First reviewer to keep apart"
                  list="matching-people"
                  className="w-40"
                  placeholder="Andrew ID"
                  value={pairA}
                  onChange={(e) => setPairA(e.target.value.trim().toLowerCase())}
                />
                <span>and</span>
                <Input
                  aria-label="Second reviewer to keep apart"
                  list="matching-people"
                  className="w-40"
                  placeholder="Andrew ID"
                  value={pairB}
                  onChange={(e) => setPairB(e.target.value.trim().toLowerCase())}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    pairA === "" ||
                    pairB === "" ||
                    pairA === pairB ||
                    pairs.some((p) => p.includes(pairA) && p.includes(pairB))
                  }
                  onClick={() =>
                    edit(() => {
                      setPairs([...pairs, [pairA, pairB]]);
                      setPairA("");
                      setPairB("");
                    })
                  }
                >
                  Keep apart
                </Button>
              </div>
            </div>
          </div>
        </details>
      </fieldset>

      <div className="grid gap-2">
        <Button
          className="justify-self-start"
          type="submit"
          variant={plan && !plan.applied ? "outline" : "default"}
          disabled={everyone.length === 0 || busy}
        >
          {busy ? "Working…" : "Save and preview"}
        </Button>
        <FieldHint>
          Reviewers must have signed in to Recruit once. Assigning gives them access to only the
          applications they’re asked to read.
        </FieldHint>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg bg-warning-subtle p-3 text-warning">
          {refusalMessage(
            error,
            "That didn’t work. Check the Andrew IDs, then save and preview again.",
          )}
        </p>
      ) : null}

      {plan ? (
        <Plan
          plan={plan}
          busy={busy}
          onConfirm={(token) => assign.mutate({ params, body: { token } })}
        />
      ) : null}
    </form>
  );
}

interface PlanView {
  token: string;
  applied: boolean;
  target: number;
  applications: number;
  shortfalls: { pool: string | null; applications: number; reads: number }[];
  loads: { reviewerId: string; existing: number; added: number }[];
  additions: unknown[];
}

function Plan({
  plan,
  busy,
  onConfirm,
}: {
  plan: PlanView;
  busy: boolean;
  onConfirm: (token: string) => void;
}) {
  return (
    <section aria-label="Assignment plan" className="grid gap-3 border-t pt-4">
      <p role="status" className="font-medium">
        {plan.applied
          ? `Done. ${count(plan.additions.length, "read")} assigned.`
          : plan.additions.length === 0
            ? "There is nothing new to assign."
            : `This assigns ${count(plan.additions.length, "read")} across ${count(plan.applications, "application")}, aiming for ${plan.target} each.`}
      </p>
      {plan.shortfalls.length === 0 ? null : (
        <div role="alert" className="rounded-lg bg-warning-subtle p-3 text-warning">
          <ul className="grid gap-1">
            {plan.shortfalls.map((short) => (
              <li key={short.pool ?? ""}>
                {short.pool === null
                  ? `${count(short.applications, "application still needs", "applications still need")} more readers (${count(short.reads, "read")} in all).`
                  : `${count(short.applications, "application has", "applications have")} too few readers from ${short.pool}.`}
              </li>
            ))}
          </ul>
          <p className="mt-1">Add reviewers or change the rules above, then preview again.</p>
        </div>
      )}
      <table className="w-full text-left">
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-1 font-medium">Reviewer</th>
            <th className="py-1 font-medium">Already has</th>
            <th className="py-1 font-medium">New</th>
            <th className="py-1 font-medium">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {plan.loads.map((row) => (
            <tr key={row.reviewerId}>
              <th scope="row" className="py-1.5 font-semibold">
                {row.reviewerId}
              </th>
              <td>{row.existing}</td>
              <td>{row.added}</td>
              <td>{row.existing + row.added}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {plan.applied || plan.additions.length === 0 ? null : (
        <Button
          type="button"
          className="justify-self-start"
          disabled={busy}
          onClick={() => onConfirm(plan.token)}
        >
          {`Assign ${count(plan.additions.length, "read")}`}
        </Button>
      )}
    </section>
  );
}
