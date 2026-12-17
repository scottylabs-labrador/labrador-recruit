import { createFileRoute, Link } from "@tanstack/react-router";

import { Badge } from "@/components/ui/badge.tsx";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/cycles/$cycleId/forms")({
  component: CycleFormsPage,
});

function CycleFormsPage() {
  const { cycleId } = Route.useParams();
  const forms = $api.useQuery("get", "/cycles/{cycleId}/forms", {
    params: { path: { cycleId } },
  });

  if (forms.isPending) {
    return (
      <main className="mx-auto w-full max-w-[1100px] px-6 py-10">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mt-6 h-24 w-full" />
        <Skeleton className="mt-3 h-24 w-full" />
      </main>
    );
  }

  if (forms.isError) {
    return (
      <main className="mx-auto w-full max-w-[1100px] px-6 py-10">
        <h1 className="text-xl font-semibold">Could not load your forms</h1>
        <p className="mt-2 max-w-[62ch] text-sm leading-6 text-muted-foreground">
          The request failed or you do not have access to forms in this cycle. Check the cycle link
          or ask its administrator to grant the right team access.
        </p>
        <Button className="mt-4" variant="outline" onClick={() => void forms.refetch()}>
          Try again
        </Button>
      </main>
    );
  }

  const list = forms.data ?? [];

  return (
    <main className="mx-auto w-full max-w-[1100px] px-6 py-10">
      <header className="max-w-[70ch]">
        <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          ScottyLabs Recruit / Team workspace
        </p>
        <h1 className="mt-2 text-2xl font-semibold">Application questions</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Forms are filtered by your live team permissions. Open a form to edit its draft; publishing
          remains limited to the authorized team director.
        </p>
      </header>

      {list.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-border bg-muted/20 p-6">
          <h2 className="text-base font-semibold">No editable forms are available</h2>
          <p className="mt-2 max-w-[62ch] text-sm leading-6 text-muted-foreground">
            A form may not have been created for this cycle yet, or your account may not have a
            question editor or director grant for its team. Ask the cycle administrator to check
            the team setup and access grants.
          </p>
        </section>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {list.map((form) => (
            <li key={form.formId}>
              <article className="flex h-full flex-col rounded-xl border border-border bg-card p-5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold">{form.title}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {form.kind === "common"
                        ? "Shared application questions"
                        : "Team application questions"}
                    </p>
                  </div>
                  <Badge variant="outline">{form.kind === "common" ? "Shared" : "Team"}</Badge>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  {form.teamId === null
                    ? "Available to every applicant"
                    : "Available to applicants for this team"}
                </p>
                <div className="mt-5">
                  <Link
                    to="/admin/forms/$formId"
                    params={{ formId: form.formId }}
                    className={cn(buttonVariants({ variant: "outline" }))}
                  >
                    Open question editor
                  </Link>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
