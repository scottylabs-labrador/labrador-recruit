import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "react-toastify";

import { RubricList } from "@/components/TeamRubric";
import { Badge } from "@/components/ui/badge.tsx";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { absenceIsNormal, refusalMessage } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/cycles/$cycleId/forms")({
  component: CycleFormsPage,
});

function CycleFormsPage() {
  const { cycleId } = Route.useParams();
  const navigate = useNavigate();
  const access = $api.useQuery("get", "/me", {});
  const forms = $api.useQuery("get", "/cycles/{cycleId}/forms", {
    params: { path: { cycleId } },
  });
  const openings = $api.useQuery(
    "get",
    "/admin/cycles/{cycleId}/openings",
    { params: { path: { cycleId } } },
    absenceIsNormal,
  );
  const createForm = $api.useMutation("post", "/cycles/{cycleId}/forms", {
    onSuccess: (created) => {
      toast.success("Form created as a draft.");
      void navigate({ to: "/admin/forms/$formId", params: { formId: created.formId } });
    },
    onError: (error) =>
      toast.error(
        refusalMessage(
          error,
          "Could not create the form. Check your committee access and try again.",
        ),
      ),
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
          or ask its administrator to grant the right committee access.
        </p>
        <Button className="mt-4" variant="outline" onClick={() => void forms.refetch()}>
          Try again
        </Button>
      </main>
    );
  }

  const list = forms.data ?? [];
  const openingsById = new Map(
    (openings.data ?? []).map((opening) => [opening.openingId, opening]),
  );
  const existingOpeningIds = new Set(list.flatMap((form) => form.openingId ?? []));
  const openingsWithoutForms = (openings.data ?? []).filter(
    (opening) => opening.canCreateForm && !existingOpeningIds.has(opening.openingId),
  );

  return (
    <main className="mx-auto w-full max-w-[1100px] px-6 py-10">
      <header className="max-w-[70ch]">
        <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          ScottyLabs Recruit / Committee workspace
        </p>
        <h1 className="mt-2 text-2xl font-semibold">Application questions</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Forms and openings come from your live committee permissions. Create a draft for one of
          your openings or open an existing form to edit its questions. Publishing remains a
          director action.
        </p>
      </header>

      <RubricList cycleId={cycleId} openings={openings.data ?? []} />
      {access.data?.adminSetup && forms.data && !forms.data.some((f) => f.kind === "common") ? (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5">
          <div>
            <h2 className="font-semibold">Shared questions</h2>
            <p className="text-sm text-muted-foreground">
              Start with two editable example questions. Applicants answer once for all committees.
              The Director of ScottyLabs approves the shared questions by publishing them before
              recruitment opens.
            </p>
          </div>
          <Button
            disabled={createForm.isPending}
            onClick={() =>
              createForm.mutate({ params: { path: { cycleId } }, body: { useTemplate: true } })
            }
          >
            Create shared form
          </Button>
        </section>
      ) : null}
      {openingsWithoutForms.length > 0 ? (
        <section aria-labelledby="new-team-forms" className="mt-8">
          <h2 id="new-team-forms" className="text-base font-semibold">
            Openings without a form
          </h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {openingsWithoutForms.map((opening) => (
              <li
                key={opening.openingId}
                className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4"
              >
                <div>
                  <h3 className="font-medium">{opening.teamName}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Create its application questions.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {opening.canManageApplicants ? (
                    <Link
                      to="/admin/cycles/$cycleId/teams/$teamId/applicants"
                      params={{ cycleId, teamId: opening.teamId }}
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                    >
                      View applicants
                    </Link>
                  ) : null}
                  <Button
                    disabled={createForm.isPending}
                    onClick={() =>
                      createForm.mutate({
                        params: { path: { cycleId } },
                        body: { openingId: opening.openingId },
                      })
                    }
                  >
                    {createForm.isPending ? "Creating…" : "Create form"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {list.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-border bg-muted/20 p-6">
          <h2 className="text-base font-semibold">No editable forms are available</h2>
          <p className="mt-2 max-w-[62ch] text-sm leading-6 text-muted-foreground">
            A form may not have been created for this cycle yet, or your account may not have a
            question editor or director grant for its committee. Ask the cycle administrator to
            check the committee setup and access grants.
          </p>
        </section>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {list.map((form) => {
            const opening = form.openingId ? openingsById.get(form.openingId) : undefined;
            return (
              <li key={form.formId}>
                <article className="flex h-full flex-col rounded-xl border border-border bg-card p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold">{form.title}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {form.kind === "common"
                          ? "Shared application questions"
                          : "Committee application questions"}
                      </p>
                    </div>
                    <Badge variant="outline">
                      {form.kind === "common" ? "Shared" : "Committee"}
                    </Badge>
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    {form.teamId === null
                      ? "Available to every applicant"
                      : "Available to applicants for this committee"}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Link
                      to="/admin/forms/$formId"
                      params={{ formId: form.formId }}
                      className={cn(buttonVariants({ variant: "outline" }))}
                    >
                      Open question editor
                    </Link>
                    {opening?.canManageApplicants ? (
                      <Link
                        to="/admin/cycles/$cycleId/teams/$teamId/applicants"
                        params={{ cycleId, teamId: opening.teamId }}
                        className={cn(buttonVariants({ variant: "outline" }))}
                      >
                        View applicants
                      </Link>
                    ) : null}
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
