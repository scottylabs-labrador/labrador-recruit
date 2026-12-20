import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { $api } from "@/lib/apiClient";

interface Props {
  cycleId: string;
  teamId: string;
  onAssigned: () => void;
}

export function DistributeReviews({ cycleId, teamId, onAssigned }: Props) {
  const [pool, setPool] = useState("");
  const mutation = $api.useMutation("post", "/cycles/{cycleId}/teams/{teamId}/distribution", {
    onSuccess: (result) => {
      if (result.applied) onAssigned();
    },
  });
  const reviewerIds = pool.split(/[,\s]+/).filter(Boolean);
  function submit(token?: string) {
    mutation.mutate({ params: { path: { cycleId, teamId } }, body: { reviewerIds, token } });
  }
  const plan = mutation.data;
  const error: unknown = mutation.error;
  return (
    <details className="mb-5 rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-semibold">Distribute reviews</summary>
      <div className="mt-4 grid gap-3 text-sm">
        <p>
          Balance reads across all submitted applications in this committee, including those outside
          your filters. Existing assignments stay in place. We skip self-reviews and conflicts, and
          break ties at random.
        </p>
        <label className="grid gap-1 font-medium">
          Reviewer Andrew IDs, separated by commas or spaces
          <Textarea
            rows={2}
            value={pool}
            disabled={mutation.isPending}
            onChange={(e) => {
              setPool(e.target.value);
              mutation.reset();
            }}
          />
        </label>
        <p className="text-muted-foreground">
          Reviewers must have signed in once. Confirming grants committee reviewer access to anyone
          receiving new work.
        </p>
        <Button
          className="justify-self-start"
          type="button"
          variant="outline"
          disabled={!reviewerIds.length || mutation.isPending}
          onClick={() => submit()}
        >
          {mutation.isPending ? "Working..." : "Preview distribution"}
        </Button>
        {mutation.isError && (
          <p role="alert">
            {error &&
            typeof error === "object" &&
            "message" in error &&
            typeof error.message === "string"
              ? error.message
              : "Unable to distribute reviews. Check the reviewer IDs and preview again."}
          </p>
        )}
        {plan && (
          <>
            <p role="status" className="font-medium">
              {plan.applied ? "Saved" : "Proposed"} {plan.additions.length} new assignments across{" "}
              {plan.applications} eligible applications. Target of {plan.target} reads each.
            </p>
            {plan.unfilled > 0 && (
              <p role="alert" className="rounded-lg bg-warning-subtle p-3 text-warning">
                {plan.shortApplications} applications still need {plan.unfilled} more reads in
                total. Add more reviewers and preview again to fill them.
              </p>
            )}
            <ul className="max-h-64 divide-y overflow-auto rounded-lg border px-3">
              {plan.loads.map((row) => (
                <li className="flex flex-wrap justify-between gap-2 py-2" key={row.reviewerId}>
                  <strong>{row.reviewerId}</strong>
                  <span>
                    {row.existing} existing + {row.added} new = {row.existing + row.added} total
                  </span>
                </li>
              ))}
            </ul>
            {!plan.applied && plan.additions.length > 0 && (
              <Button
                type="button"
                className="justify-self-start"
                disabled={mutation.isPending}
                onClick={() => submit(plan.token)}
              >
                Confirm {plan.additions.length} assignments
              </Button>
            )}
          </>
        )}
      </div>
    </details>
  );
}
