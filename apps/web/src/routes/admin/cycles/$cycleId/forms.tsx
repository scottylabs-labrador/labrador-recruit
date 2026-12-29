import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "react-toastify";

import { TeamRubric } from "@/components/TeamRubric";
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
      toast.success("Ready to edit. Applicants see nothing until it’s published.");
      void navigate({ to: "/admin/forms/$formId", params: { formId: created.formId } });
    },
    onError: (error) =>
      toast.error(
        refusalMessage(error, "Could not create these questions. Refresh the page and try again."),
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
        <h1 className="text-xl font-semibold">This cycle didn’t load</h1>
        <p className="mt-2 max-w-[62ch] text-sm leading-6 text-muted-foreground">
          You may not have a role in it. Try again, or ask the Director of ScottyLabs to add you.
        </p>
        <Button className="mt-4" variant="outline" onClick={() => void forms.refetch()}>
          Try again
        </Button>
      </main>
    );
  }

  const list = forms.data ?? [];
  const cycleName = access.data?.staffCycles.find((cycle) => cycle.id === cycleId)?.name;
  const shared = list.find((form) => form.kind === "common");
  const committees = openings.data ?? [];
  // A question editor is sent their form but not the committee's settings.
  const others = list.filter(
    (form) =>
      form.kind !== "common" && !committees.some((opening) => opening.openingId === form.openingId),
  );
  const canWriteShared = shared === undefined && access.data?.adminSetup === true;
  const nothing = !shared && !canWriteShared && committees.length === 0 && others.length === 0;
  const editLink = (formId: string, label: string) => (
    <Link
      to="/admin/forms/$formId"
      params={{ formId }}
      className={cn(buttonVariants({ variant: "outline" }))}
    >
      {label}
    </Link>
  );

  return (
    <main className="mx-auto w-full max-w-[1100px] px-6 py-10">
      <header className="max-w-[70ch]">
        <Link to="/admin" className="text-sm font-medium text-primary underline underline-offset-4">
          All cycles
        </Link>
        <h1 className="mt-3 text-3xl font-semibold">{cycleName ?? "Committees in this cycle"}</h1>
        <p className="mt-3 leading-7 text-muted-foreground">
          Each committee writes its own questions and rubric, then reads its own applications.
        </p>
        <Link
          to="/help/$role"
          params={{ role: "committee-director" }}
          className="mt-3 inline-block text-sm font-medium text-primary underline underline-offset-4"
        >
          Read the guide for directors
        </Link>
      </header>

      {shared || canWriteShared ? (
        <section
          aria-labelledby="shared-questions"
          className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5"
        >
          <div className="max-w-[62ch]">
            <h2 id="shared-questions" className="text-lg font-semibold">
              Shared questions
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Every applicant answers these once, and every committee they pick can read them.
              {shared
                ? null
                : " You’ll start with two examples to edit. The Director of ScottyLabs publishes them before applications open."}
            </p>
          </div>
          {shared ? (
            editLink(shared.formId, "Open shared questions")
          ) : (
            <Button
              disabled={createForm.isPending}
              onClick={() =>
                createForm.mutate({ params: { path: { cycleId } }, body: { useTemplate: true } })
              }
            >
              Write shared questions
            </Button>
          )}
        </section>
      ) : null}

      <ul className="mt-6 grid gap-6">
        {committees.map((opening) => {
          const form = list.find((row) => row.openingId === opening.openingId);
          const headingId = `committee-${opening.openingId}`;
          return (
            <li key={opening.openingId}>
              <section
                aria-labelledby={headingId}
                className="rounded-2xl border bg-card p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id={headingId} className="text-xl font-semibold">
                    {opening.teamName}
                  </h2>
                  <Badge variant={opening.status === "open" ? "success" : "muted"}>
                    {opening.status === "open"
                      ? "Open"
                      : opening.status === "closed"
                        ? "Closed"
                        : "Not open yet"}
                  </Badge>
                </div>
                <div className="mt-4 grid gap-3">
                  <Task name="Questions" explains="What applicants answer for this committee.">
                    {form ? (
                      editLink(form.formId, "Edit questions")
                    ) : opening.canCreateForm ? (
                      <Button
                        disabled={createForm.isPending}
                        onClick={() =>
                          createForm.mutate({
                            params: { path: { cycleId } },
                            body: { openingId: opening.openingId },
                          })
                        }
                      >
                        {createForm.isPending ? "Creating…" : "Write questions"}
                      </Button>
                    ) : (
                      <span className="text-sm text-muted-foreground">Not written yet</span>
                    )}
                  </Task>
                  {opening.canManageRubric ? (
                    <TeamRubric
                      cycleId={cycleId}
                      teamId={opening.teamId}
                      teamName={opening.teamName}
                    />
                  ) : null}
                  {opening.canReadApplicants ? (
                    <Task
                      name="Applications"
                      explains="Assign reviewers, compare scores and make decisions."
                    >
                      <Link
                        to="/admin/cycles/$cycleId/teams/$teamId/applicants"
                        params={{ cycleId, teamId: opening.teamId }}
                        className={cn(buttonVariants({ variant: "outline" }))}
                      >
                        Open applications
                      </Link>
                    </Task>
                  ) : null}
                </div>
              </section>
            </li>
          );
        })}
        {others.map((form) => (
          <li key={form.formId}>
            <section
              aria-labelledby={`form-${form.formId}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5 shadow-sm"
            >
              <h2 id={`form-${form.formId}`} className="text-xl font-semibold">
                {form.title}
              </h2>
              {editLink(form.formId, "Edit questions")}
            </section>
          </li>
        ))}
      </ul>

      {nothing ? (
        <section className="mt-8 rounded-2xl border border-dashed border-border p-6">
          <h2 className="font-semibold">Nothing here yet</h2>
          <p className="mt-2 max-w-[62ch] text-sm leading-6 text-muted-foreground">
            No committee has been added to this cycle, or you don’t have a role in one. Ask the
            Director of ScottyLabs to add you.
          </p>
        </section>
      ) : null}
    </main>
  );
}

/** One thing to do for a committee, and the way to it. */
function Task({
  name,
  explains,
  children,
}: {
  name: string;
  explains: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
      <div>
        <h3 className="font-semibold">{name}</h3>
        <p className="text-sm text-muted-foreground">{explains}</p>
      </div>
      {children}
    </div>
  );
}
