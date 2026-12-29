import { useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button.tsx";
import { $api } from "@/lib/apiClient";
import { absenceIsNormal, refusalMessage } from "@/lib/queryClient";

function many(count: number, one: string, more = `${one}s`) {
  return `${count} ${count === 1 ? one : more}`;
}

/**
 * Deletes a cycle nobody has applied to (ADR 0015).
 *
 * Shows nothing to somebody who may not delete cycles: the server answers them
 * with a 404. The server also decides whether the cycle can go, and checks
 * again when the button is pressed.
 */
export function DeleteCycle({ cycleId, onDeleted }: { cycleId: string; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const params = { path: { cycleId } };
  const summary = $api.useQuery(
    "get",
    "/admin/cycles/{cycleId}/deletion",
    { params },
    absenceIsNormal,
  );
  const remove = $api.useMutation("delete", "/admin/cycles/{cycleId}", {
    onSuccess: () => {
      toast.success(`${summary.data?.name ?? "The cycle"} was deleted.`);
      onDeleted();
    },
    onError: (error) => {
      setConfirming(false);
      void summary.refetch();
      toast.error(refusalMessage(error, "Could not delete this cycle. Try again in a moment."));
    },
  });
  const data = summary.data;
  if (data === undefined) return null;

  const goes = [
    data.committees > 0 ? `${many(data.committees, "committee")} added to it` : null,
    data.forms > 0 ? many(data.forms, "application form") : null,
    data.staffGrants > 0
      ? `access for ${many(data.staffGrants, "director or reviewer", "directors and reviewers")}`
      : null,
    data.invitations > 0 ? many(data.invitations, "invitation") : null,
    data.visitors > 0
      ? `${many(data.visitors, "student profile")} with no application started`
      : null,
  ].filter((line) => line !== null);

  return (
    <section
      aria-labelledby="delete-cycle-title"
      className="mt-6 rounded-xl border border-border bg-card p-4 text-sm"
    >
      <h3 id="delete-cycle-title" className="font-semibold text-foreground">
        Delete this cycle
      </h3>
      {!data.deletable ? (
        <p className="mt-1 leading-6 text-muted-foreground">
          {many(data.applicants, "student has", "students have")} started applying to {data.name},
          so it can’t be deleted. You can archive it once results are out.
        </p>
      ) : !confirming ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <p className="leading-6 text-muted-foreground">
            Nobody has applied to {data.name} yet, so you can remove it completely.
          </p>
          <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
            Delete cycle…
          </Button>
        </div>
      ) : (
        <div role="group" aria-label={`Confirm deleting ${data.name}`} className="mt-2">
          <p className="leading-6">
            Delete <strong>{data.name}</strong> for good? This can’t be undone.
          </p>
          {goes.length === 0 ? null : (
            <>
              <p className="mt-2 text-muted-foreground">These go with it:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                {goes.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-2 text-muted-foreground">
            The committees themselves stay, ready for another cycle.
          </p>
          <div className="mt-3 flex gap-2">
            <Button
              type="button"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate({ params })}
            >
              {remove.isPending ? "Deleting…" : `Delete ${data.name}`}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={remove.isPending}
              onClick={() => setConfirming(false)}
            >
              Keep it
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
