import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "react-toastify";

import { DeleteCycle } from "@/components/DeleteCycle.tsx";
import { DeveloperAccess } from "@/components/DeveloperAccess.tsx";
import { DirectorPicker } from "@/components/DirectorPicker";
import { RecruitArt } from "@/components/recruit/RecruitArt.tsx";
import { RubricList } from "@/components/TeamRubric";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { FieldHint, Input, Label, Select, Textarea } from "@/components/ui/field.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { useSession } from "@/lib/authClient";
import { cycleSlug, freeCycleName } from "@/lib/cycleName.ts";
import { refusalMessage } from "@/lib/queryClient";

function field(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nextCycleStatus(status: string): string | null {
  switch (status) {
    case "draft":
      return "scheduled";
    case "scheduled":
      return "open";
    case "open":
      return "closed";
    case "closed":
      return "reviewing";
    case "decisions_released":
      return "archived";
    default:
      return null;
  }
}

export const Route = createFileRoute("/admin/setup")({
  component: RecruitmentSetupPage,
});

function RecruitmentSetupPage() {
  const { data: session } = useSession();
  const access = $api.useQuery("get", "/me", {});
  const initialize = $api.useMutation("post", "/admin/bootstrap/org-admin", {
    onSuccess: () => {
      void access.refetch();
      toast.success(
        "Organization access enabled. Open the staff workspace to manage shared forms.",
      );
    },
    onError: (error) =>
      toast.error(
        refusalMessage(
          error,
          "Could not initialize access. An organization administrator may already exist.",
        ),
      ),
  });
  const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const cycles = $api.useQuery("get", "/admin/cycles", {});
  // Only the Director of ScottyLabs chooses their successor, or the Keycloak
  // admin group while nobody holds the office. The server decides (ADR 0013).
  const canAppoint = access.data?.canAppointDirector === true;
  const seesLeadership = canAppoint || access.data?.canAssignDirectors === true;
  const office = $api.useQuery(
    "get",
    "/admin/scottylabs-director",
    {},
    { enabled: seesLeadership },
  );
  const [term, setTerm] = useState("");
  const [year, setYear] = useState("");
  const [typedName, setTypedName] = useState<string | null>(null);
  const [opensAtLocal, setOpensAtLocal] = useState("");
  const semester = term && year ? `${term} ${year}` : "";
  const existingCycles = cycles.data ?? [];
  const suggestedName = semester ? freeCycleName(semester, existingCycles) : "";
  const cycleName = typedName ?? suggestedName;
  const sameNamed = existingCycles.find((cycle) => cycle.slug === cycleSlug(cycleName));
  const [appointment, setAppointment] = useState<string | null>(null);
  const appoint = $api.useMutation("post", "/admin/scottylabs-director", {
    onSuccess: async () => {
      setAppointment(null);
      await Promise.all([office.refetch(), access.refetch()]);
      toast.success("Director access updated.");
    },
    onError: (error) =>
      toast.error(
        refusalMessage(
          error,
          "Could not change director access. Refresh and check the Exec roster.",
        ),
      ),
  });
  const leaders = $api.useQuery("get", "/admin/leadership", {}, { enabled: seesLeadership });
  const [draft, setDraft] = useState("");
  const removeLeader = $api.useMutation("post", "/admin/leadership/remove", {
    onSuccess: async () => {
      await leaders.refetch();
      toast.success("Roster entry removed.");
    },
    onError: (error) => toast.error(refusalMessage(error, "Unable to remove roster entry.")),
  });
  const saveLeaders = $api.useMutation("post", "/admin/leadership", {
    onSuccess: async (result) => {
      setDraft("");
      await leaders.refetch();
      toast.success(result.count + " roster entries saved.");
    },
    onError: (error) =>
      toast.error(
        refusalMessage(
          error,
          "Check names, titles, sections and Andrew IDs. Each ID can appear once per section.",
        ),
      ),
  });
  const defaults = $api.useQuery(
    "get",
    "/admin/director-defaults",
    {},
    { enabled: access.data?.canAssignDirectors === true },
  );
  const governance = $api.useQuery(
    "get",
    "/admin/governance",
    {},
    { enabled: false, retry: false },
  );
  const suggestions = governance.isError ? undefined : governance.data;
  const saveDefault = $api.useMutation("post", "/admin/director-defaults", {
    onSuccess: async () => {
      await defaults.refetch();
      toast.success("Director preference saved.");
    },
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not save. Check the Andrew ID and try again.")),
  });
  const teams = $api.useQuery("get", "/admin/teams", {});
  const [selectedCycleId, setSelectedCycleId] = useState("");
  const [confirmCycleStatus, setConfirmCycleStatus] = useState<string | null>(null);
  const [confirmOpeningId, setConfirmOpeningId] = useState<string | null>(null);
  const openings = $api.useQuery(
    "get",
    "/admin/cycles/{cycleId}/openings",
    { params: { path: { cycleId: selectedCycleId } } },
    { enabled: selectedCycleId !== "" },
  );

  const createCycle = $api.useMutation("post", "/admin/cycles", {
    onSuccess: (data) => {
      void cycles.refetch();
      setConfirmCycleStatus(null);
      setConfirmOpeningId(null);
      setSelectedCycleId(data.id);
      toast.success("Recruitment cycle created as a draft.");
    },
    onError: (error) =>
      toast.error(
        refusalMessage(error, "Could not create this cycle. Check your access and try again."),
      ),
  });
  const createTeam = $api.useMutation("post", "/admin/teams", {
    onSuccess: () => {
      void teams.refetch();
      toast.success("Committee added.");
    },
    onError: (error) =>
      toast.error(
        refusalMessage(error, "Could not add this committee. Check your access and try again."),
      ),
  });
  const [addingOpenings, setAddingOpenings] = useState(false);
  const createOpening = $api.useMutation("post", "/admin/cycles/{cycleId}/openings");
  const transitionCycle = $api.useMutation("post", "/admin/cycles/{cycleId}/transition", {
    onSuccess: () => {
      setConfirmCycleStatus(null);
      void cycles.refetch();
      void openings.refetch();
      toast.success("Cycle status updated.");
    },
    onError: (error) =>
      toast.error(
        refusalMessage(
          error,
          "The cycle could not move to that status. Check the dates, published forms and committee rubrics.",
        ),
      ),
  });
  const transitionOpening = $api.useMutation(
    "post",
    "/admin/cycles/{cycleId}/openings/{openingId}/transition",
    {
      onSuccess: () => {
        setConfirmOpeningId(null);
        void openings.refetch();
        toast.success("Committee opening status updated.");
      },
      onError: (error) =>
        toast.error(
          refusalMessage(
            error,
            "The opening could not move to that status. Check the dates, published form and rubric.",
          ),
        ),
    },
  );

  const canManageSetup = !cycles.isPending && !cycles.isError && !teams.isPending && !teams.isError;
  const selectedCycle = cycles.data?.find((cycle) => cycle.id === selectedCycleId);
  const isArchived = selectedCycle?.status === "archived";

  if (cycles.isPending || teams.isPending) {
    return (
      <div className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="mt-6 h-52 w-full" />
      </div>
    );
  }

  if (!canManageSetup) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-12 sm:px-8">
        <div className="rounded-2xl border border-danger-border bg-danger-subtle p-6 text-danger">
          <h1 className="text-xl font-semibold">Setup access unavailable</h1>
          <p className="mt-2 text-sm leading-6">
            This workspace could not load the cycle and committee setup data for your account. Ask a
            ScottyLabs organization admin to grant the appropriate access.
          </p>
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-background">
      <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        <header className="workspace-intro mb-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              Staff workspace
            </p>
            <h1 className="mt-2 text-4xl tracking-tight sm:text-5xl">Recruitment setup</h1>
            <p className="mt-3 max-w-[56ch] leading-7 text-muted-foreground">
              Create or select a cycle, choose participating committees and assign their directors.
            </p>
            <div className="flex flex-wrap items-baseline gap-x-5">
              <a
                href="#committees"
                className="mt-3 inline-block font-semibold text-primary underline underline-offset-4"
              >
                Manage committees and directors
              </a>
              <a
                href="/demo.html"
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-block text-sm font-semibold text-primary underline underline-offset-4"
              >
                Try the four-role demo with sample data
              </a>
            </div>
          </div>
          <RecruitArt scene="calendar" className="staff-art" />
        </header>
        {session?.user && access.data?.adminSetup && !access.data.staff ? (
          <section className="mb-5 rounded-xl border border-border bg-accent p-5">
            <h2 className="font-semibold">Set up the first organization administrator</h2>
            <p className="my-3 text-sm text-foreground">
              This one-time step gives {session.user.id} permission to assign directors and publish
              shared questions. If a recruitment administrator already exists, ask them to manage
              access.
            </p>
            <Button
              disabled={initialize.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    "Become the first organization administrator for ScottyLabs Recruit?",
                  )
                )
                  initialize.mutate({ body: { userId: session.user.id } });
              }}
            >
              Enable organization access
            </Button>
          </section>
        ) : null}

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <div className="h-1 bg-primary/70" />
          <CardHeader>
            <CardTitle>Create a recruitment cycle</CardTitle>
            <CardDescription>
              Every new cycle begins in Draft and starts with no applicant access.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const closesAtLocal = field(data, "closesAt");
                const opensAt = new Date(opensAtLocal);
                const closesAt = new Date(closesAtLocal);
                const name = cycleName.trim();
                if (cycleSlug(name) === "") {
                  toast.error("Give the cycle a name with at least one letter or number.");
                  return;
                }
                if (sameNamed) {
                  toast.error(
                    `${sameNamed.name} already exists. Give this cycle a different name.`,
                  );
                  return;
                }
                if (!opensAtLocal || Number.isNaN(opensAt.getTime())) {
                  toast.error("Choose an opening date and time.");
                  return;
                }
                if (!closesAtLocal || Number.isNaN(closesAt.getTime()) || closesAt <= opensAt) {
                  toast.error("The closing date and time must be later than the opening.");
                  return;
                }
                if (closesAt <= new Date()) {
                  toast.error("The closing date and time must be in the future.");
                  return;
                }
                const submittedForm = event.currentTarget;
                createCycle.mutate(
                  {
                    body: {
                      name,
                      slug: cycleSlug(name),
                      description: field(data, "description") || null,
                      maxCommitteesPerApplicant: Number(field(data, "committeeLimit")) || null,
                      timeZone: browserTimeZone,
                      opensAt: opensAt.toISOString(),
                      closesAt: closesAt.toISOString(),
                    },
                  },
                  {
                    onSuccess: () => {
                      submittedForm.reset();
                      setTerm("");
                      setYear("");
                      setTypedName(null);
                      setOpensAtLocal("");
                    },
                  },
                );
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="cycle-term">Semester</Label>
                  <Select
                    id="cycle-term"
                    name="term"
                    required
                    value={term}
                    onChange={(event) => setTerm(event.target.value)}
                  >
                    <option value="" disabled>
                      Choose a semester
                    </option>
                    <option>Spring</option>
                    <option>Fall</option>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="cycle-year">Year</Label>
                  <Input
                    type="number"
                    id="cycle-year"
                    name="year"
                    required
                    min={2000}
                    max={9999}
                    placeholder="2027"
                    value={year}
                    onChange={(event) => setYear(event.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="cycle-name">Cycle name</Label>
                <Input
                  id="cycle-name"
                  name="name"
                  required
                  placeholder="Spring 2027"
                  value={cycleName}
                  onChange={(event) => setTypedName(event.target.value)}
                  aria-describedby="cycle-name-hint"
                />
                <FieldHint id="cycle-name-hint" aria-live="polite">
                  {sameNamed
                    ? `${sameNamed.name} already exists. Give this cycle a different name.`
                    : typedName === null && suggestedName !== semester
                      ? `You already have a ${semester} cycle, so this one needs its own name. Change it to anything you like.`
                      : "Applicants see this name."}
                </FieldHint>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="cycle-description">Description</Label>
                <Textarea
                  id="cycle-description"
                  name="description"
                  placeholder="A short description for applicants."
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="cycle-opens-at">Opens at ({browserTimeZone})</Label>
                  <Input
                    id="cycle-opens-at"
                    name="opensAt"
                    type="datetime-local"
                    required
                    value={opensAtLocal}
                    onChange={(event) => setOpensAtLocal(event.target.value)}
                    aria-describedby="cycle-opens-at-hint"
                  />
                  <FieldHint id="cycle-opens-at-hint" aria-live="polite">
                    {opensAtLocal && new Date(opensAtLocal) <= new Date()
                      ? "This date has passed. Applications start when you open the cycle."
                      : null}
                  </FieldHint>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="cycle-closes-at">Closes at ({browserTimeZone})</Label>
                  <Input id="cycle-closes-at" name="closesAt" type="datetime-local" required />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="committee-limit">Maximum committees per applicant</Label>
                <Input
                  id="committee-limit"
                  name="committeeLimit"
                  type="number"
                  min={1}
                  placeholder="No limit"
                  aria-describedby="committee-limit-hint"
                />
                <FieldHint id="committee-limit-hint">Leave blank for no limit.</FieldHint>
              </div>
              <FieldHint>
                Applicants can apply only during these dates once the cycle is open.
              </FieldHint>
              <Button type="submit" disabled={createCycle.isPending}>
                {createCycle.isPending ? "Creating…" : "Create draft cycle"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="mt-5 overflow-hidden rounded-2xl border-border shadow-sm">
          <div className="h-1 bg-primary/70" />
          <CardHeader>
            <CardTitle id="committees">Committees and directors</CardTitle>
            <CardDescription>
              Add committees as drafts. Publish application forms and rubrics before scheduling.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {access.data?.canAssignDirectors ? (
              <div className="mb-5 space-y-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={governance.isFetching}
                  onClick={() => void governance.refetch()}
                >
                  {governance.isFetching ? "Checking governance..." : "Check ScottyLabs governance"}
                </Button>
                {governance.isError ? (
                  <p role="alert">
                    Governance unavailable. You can still add committees and assign directors
                    manually.
                  </p>
                ) : null}
                {suggestions ? (
                  <div role="status" className="rounded-lg border p-4 text-sm">
                    <p>
                      Director of ScottyLabs: {suggestions.director}. Saved preferences take
                      priority. Confirm each appointment below to grant access.
                    </p>
                    <ul className="divide-y">
                      {suggestions.committees.map((entry) => (
                        <li
                          key={entry.slug}
                          className="flex flex-wrap items-center justify-between gap-3 py-2"
                        >
                          <span>
                            {entry.name} / {entry.andrewId}
                          </span>
                          {teams.data?.some((team) => team.slug === entry.slug) ? null : (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={createTeam.isPending}
                              onClick={() =>
                                createTeam.mutate({ body: { slug: entry.slug, name: entry.name } })
                              }
                            >
                              Add {entry.name}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
            <details className="mb-5" open={teams.data?.length === 0}>
              <summary className="cursor-pointer font-medium">
                Register a new committee manually
              </summary>
              <form
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  const submittedForm = event.currentTarget;
                  createTeam.mutate(
                    {
                      body: {
                        name: field(data, "name"),
                        slug: field(data, "slug"),
                        description: field(data, "description") || null,
                        parentTeamId: null,
                      },
                    },
                    { onSuccess: () => submittedForm.reset() },
                  );
                }}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <Label htmlFor="team-name">Committee name</Label>
                    <Input id="team-name" name="name" required placeholder="Design" />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="team-slug">Short name for links</Label>
                    <Input
                      id="team-slug"
                      name="slug"
                      required
                      pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                      placeholder="design"
                      title="Lowercase letters, numbers and hyphens"
                      aria-describedby="team-slug-hint"
                    />
                    <FieldHint id="team-slug-hint">
                      Lowercase letters, numbers and hyphens. Each committee needs its own.
                    </FieldHint>
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="team-description">Description</Label>
                  <Textarea
                    id="team-description"
                    name="description"
                    placeholder="What this committee works on."
                  />
                </div>
                <Button type="submit" variant="outline" disabled={createTeam.isPending}>
                  {createTeam.isPending ? "Adding…" : "Add committee"}
                </Button>
              </form>
            </details>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
              <div className="grid gap-1.5">
                <Label htmlFor="selected-cycle">Select a cycle</Label>
                <Select
                  id="selected-cycle"
                  disabled={addingOpenings}
                  value={selectedCycleId}
                  onChange={(event) => {
                    setConfirmCycleStatus(null);
                    setConfirmOpeningId(null);
                    setSelectedCycleId(event.target.value);
                  }}
                >
                  <option value="">Choose a cycle</option>
                  {cycles.data?.map((cycle) => (
                    <option key={cycle.id} value={cycle.id}>
                      {cycle.name} · {cycle.status.replaceAll("_", " ")}
                    </option>
                  ))}
                </Select>

                {selectedCycle && (
                  <p className="text-sm text-muted-foreground">
                    Committee limit per applicant:{" "}
                    {selectedCycle.maxCommitteesPerApplicant ?? "No limit"}
                  </p>
                )}
              </div>
              {selectedCycleId !== "" && selectedCycle !== undefined ? (
                isArchived ? (
                  <p className="self-end rounded-xl border border-warning-border bg-warning-subtle p-3 text-sm leading-6 text-warning">
                    This cycle is archived. Its setup is read-only.
                  </p>
                ) : selectedCycle.isSandbox ? (
                  <p className="self-end rounded-xl border border-border bg-accent p-3 text-sm leading-6">
                    This is the test cycle, where everybody is made up.{" "}
                    <Link
                      to="/admin/test-cycle"
                      className="font-medium text-primary underline underline-offset-4"
                    >
                      Change its date, try a role or start over
                    </Link>
                  </p>
                ) : (
                  <form
                    key={selectedCycleId}
                    className="grid gap-3"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const ids = new FormData(event.currentTarget)
                        .getAll("teamId")
                        .filter((id) => typeof id === "string");
                      if (!ids.length) {
                        toast.error("Select at least one committee.");
                        return;
                      }
                      setAddingOpenings(true);
                      try {
                        const results = await Promise.allSettled(
                          ids.map((id) =>
                            createOpening.mutateAsync({
                              params: { path: { cycleId: selectedCycleId } },
                              body: { teamId: id },
                            }),
                          ),
                        );
                        await openings.refetch();
                        const failed = results.filter((r) => r.status === "rejected").length;
                        if (failed)
                          toast.error(
                            `Could not add ${failed} of ${ids.length} openings. Check the list and retry.`,
                          );
                        else toast.success("Committees added as drafts.");
                      } finally {
                        setAddingOpenings(false);
                      }
                    }}
                  >
                    <fieldset disabled={!openings.data || addingOpenings}>
                      <legend className="mb-2 text-sm font-medium">Participating committees</legend>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {teams.data?.map((team) => {
                          const included = openings.data?.some((o) => o.teamId === team.id);
                          return (
                            <label key={team.id} className="flex items-center gap-2 text-sm">
                              {included ? (
                                <input key="included" type="checkbox" disabled checked readOnly />
                              ) : (
                                <input type="checkbox" name="teamId" value={team.id} />
                              )}
                              {team.name}
                              {included ? " (added)" : ""}
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                    <Button
                      type="submit"
                      disabled={
                        addingOpenings ||
                        !openings.data ||
                        !teams.data?.some(
                          (team) => !openings.data?.some((o) => o.teamId === team.id),
                        )
                      }
                    >
                      {addingOpenings ? "Adding..." : "Add selected committees"}
                    </Button>
                  </form>
                )
              ) : null}
            </div>

            {selectedCycle && openings.data?.length ? (
              <section
                id="directors"
                aria-labelledby="directors-title"
                className="mt-6 space-y-4 rounded-xl border bg-background p-5"
              >
                <h3 id="directors-title" className="text-xl font-semibold">
                  Assign a committee director
                </h3>
                {!access.data?.canAssignDirectors ? (
                  <p className="text-sm">
                    Only a Recruit organization administrator can appoint committee directors.
                  </p>
                ) : (
                  <DirectorPicker
                    defaults={[
                      ...(defaults.data ?? []),
                      ...(teams.data ?? []).flatMap((team) => {
                        const suggestion = suggestions?.committees.find(
                          (entry) => entry.slug === team.slug,
                        );
                        return suggestion
                          ? [{ teamId: team.id, andrewId: suggestion.andrewId }]
                          : [];
                      }),
                    ]}
                    key={selectedCycleId}
                    cycle={selectedCycle}
                    openings={openings.data}
                    writable={!isArchived}
                  />
                )}
              </section>
            ) : null}
            <RubricList cycleId={selectedCycleId} openings={openings.data ?? []} />
            {selectedCycleId === "" ? null : (
              <DeleteCycle
                key={selectedCycleId}
                cycleId={selectedCycleId}
                onDeleted={() => {
                  setConfirmCycleStatus(null);
                  setConfirmOpeningId(null);
                  setSelectedCycleId("");
                  void cycles.refetch();
                  void access.refetch();
                }}
              />
            )}
            {selectedCycleId === "" ? (
              <p className="mt-5 text-sm text-muted-foreground">
                Choose a cycle to see its openings and add committees.
              </p>
            ) : openings.isPending ? (
              <Skeleton className="mt-5 h-20 w-full" />
            ) : openings.isError ? (
              <p className="mt-5 rounded-xl border border-warning-border bg-warning-subtle p-3 text-sm text-warning">
                You do not have access to openings in this cycle, or they could not be loaded.
              </p>
            ) : openings.data?.length === 0 ? (
              <p className="mt-5 rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
                No openings yet. Add one for a committee above and it will stay a draft until an
                authorized director opens it.
              </p>
            ) : (
              <>
                {selectedCycle !== undefined &&
                !isArchived &&
                nextCycleStatus(selectedCycle.status) !== null ? (
                  <div className="mt-5 rounded-xl border border-border bg-accent p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Cycle status</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Current: {selectedCycle.status.replaceAll("_", " ")}
                        </p>
                      </div>
                      {confirmCycleStatus === null ? (
                        <Button
                          variant="outline"
                          onClick={() =>
                            setConfirmCycleStatus(nextCycleStatus(selectedCycle.status))
                          }
                        >
                          Review next step
                        </Button>
                      ) : (
                        <div className="rounded-lg border border-border bg-card p-3 sm:max-w-md">
                          <p className="text-sm text-foreground">
                            Move this cycle from{" "}
                            <strong>{selectedCycle.status.replaceAll("_", " ")}</strong> to{" "}
                            <strong>{confirmCycleStatus.replaceAll("_", " ")}</strong>?
                          </p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            This action is checked and recorded in the audit log. Server time
                            controls opening dates.
                          </p>
                          <div className="mt-3 flex gap-2">
                            <Button
                              size="sm"
                              disabled={transitionCycle.isPending}
                              onClick={() =>
                                transitionCycle.mutate({
                                  params: { path: { cycleId: selectedCycleId } },
                                  body: {
                                    status: confirmCycleStatus as
                                      | "scheduled"
                                      | "open"
                                      | "closed"
                                      | "reviewing"
                                      | "archived",
                                  },
                                })
                              }
                            >
                              {transitionCycle.isPending ? "Updating…" : "Confirm transition"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmCycleStatus(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
                <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {openings.data?.map((opening) => {
                    const nextStatus =
                      opening.status === "draft"
                        ? "open"
                        : opening.status === "open"
                          ? "closed"
                          : null;
                    return (
                      <li
                        key={opening.openingId}
                        className="rounded-xl border border-border bg-card p-4"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="font-semibold text-foreground">{opening.teamName}</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              /{opening.teamSlug}
                            </p>
                          </div>
                          <Badge variant={opening.status === "open" ? "success" : "muted"}>
                            {opening.status.replaceAll("_", " ")}
                          </Badge>
                        </div>
                        {nextStatus !== null && !isArchived ? (
                          <div className="mt-4 border-t border-border pt-3">
                            {confirmOpeningId === opening.openingId ? (
                              <div>
                                <p className="text-xs leading-5 text-muted-foreground">
                                  {nextStatus === "open"
                                    ? "Opening makes this committee visible to applicants when the cycle is open. A published form and server-approved dates are required."
                                    : "Closing stops new applications for this committee."}
                                </p>
                                <div className="mt-2 flex gap-2">
                                  <Button
                                    size="sm"
                                    disabled={transitionOpening.isPending}
                                    onClick={() =>
                                      transitionOpening.mutate({
                                        params: {
                                          path: {
                                            cycleId: selectedCycleId,
                                            openingId: opening.openingId,
                                          },
                                        },
                                        body: { status: nextStatus },
                                      })
                                    }
                                  >
                                    {transitionOpening.isPending ? "Updating…" : "Confirm"}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setConfirmOpeningId(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={
                                  nextStatus === "open" &&
                                  selectedCycle?.status !== "scheduled" &&
                                  selectedCycle?.status !== "open"
                                }
                                onClick={() => setConfirmOpeningId(opening.openingId)}
                              >
                                {nextStatus === "open" ? "Review opening" : "Review close"}
                              </Button>
                            )}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </CardContent>
        </Card>

        {access.data?.canAssignDirectors ? (
          <div className="mt-5 rounded-xl border bg-card p-5">
            <DeveloperAccess
              canManage={access.data.scottyLabsDirector === true}
              cycles={existingCycles}
            />
          </div>
        ) : null}

        {seesLeadership ? (
          <details className="mt-5 rounded-xl border bg-card p-5">
            <summary className="cursor-pointer font-medium">
              Organization settings and leadership roster
            </summary>
            <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
              <div className="h-1 bg-primary/70" />
              <CardHeader>
                <CardTitle>Saved director suggestions</CardTitle>
                <CardDescription>
                  These optional Andrew IDs prefill the director search. Confirm each director under{" "}
                  <a className="underline" href="#directors">
                    cycle appointments
                  </a>{" "}
                  to grant access.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {defaults.isError ? <p role="alert">Could not load director preferences.</p> : null}
                <ul className="mt-6 divide-y divide-border rounded-xl border border-border">
                  {teams.data?.map((team) => (
                    <li
                      key={team.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                    >
                      <span className="font-medium text-foreground">Director of {team.name}</span>
                      {access.data?.canAssignDirectors && defaults.data ? (
                        <form
                          className="flex min-w-0 items-center gap-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            saveDefault.mutate({
                              body: {
                                teamId: team.id,
                                andrewId: field(new FormData(event.currentTarget), "andrewId"),
                              },
                            });
                          }}
                        >
                          <Input
                            className="min-w-0 max-w-36"
                            key={defaults.data.find((d) => d.teamId === team.id)?.andrewId ?? ""}
                            aria-label={team.name + " director Andrew ID"}
                            name="andrewId"
                            placeholder="Andrew ID"
                            maxLength={32}
                            pattern="[A-Za-z][A-Za-z0-9]{0,31}"
                            defaultValue={
                              defaults.data.find((d) => d.teamId === team.id)?.andrewId ?? ""
                            }
                          />
                          <Button
                            type="submit"
                            variant="outline"
                            aria-label={"Save " + team.name + " director"}
                            disabled={saveDefault.isPending}
                          >
                            Save
                          </Button>
                        </form>
                      ) : (
                        <span className="text-xs text-muted-foreground">/{team.slug}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            <Card className="mt-5 rounded-2xl">
              <CardHeader>
                <CardTitle>Leadership directory</CardTitle>
                <CardDescription>
                  Senior Advisory Board members can open and score submissions across all seven
                  committees. Committee directors are appointed per cycle. Other titles are for
                  reference.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <section className="rounded-xl bg-accent p-4 space-y-3">
                  <h3 className="font-semibold">Director of ScottyLabs</h3>
                  {office.isError ? (
                    <p role="alert">Could not load director access.</p>
                  ) : office.data ? (
                    <>
                      <p className="text-sm">
                        {office.data.andrewId
                          ? "Current Director: " + office.data.andrewId + "."
                          : "No director appointed yet."}{" "}
                        The Director can read every committee’s applications and decisions, and
                        manages cycles, committee directors and developer access. Changing a title
                        in the list below does not change anyone’s access.
                      </p>
                      {!canAppoint ? (
                        <p className="text-sm text-muted-foreground">
                          Only the current Director can choose who comes next.
                        </p>
                      ) : appointment === null ? (
                        <div className="flex gap-2 flex-wrap">
                          {leaders.data
                            ?.filter(
                              (r) =>
                                r.section === "Exec" &&
                                r.position === "Director of ScottyLabs" &&
                                r.andrewId !== office.data?.andrewId,
                            )
                            .map((r) => (
                              <Button key={r.andrewId} onClick={() => setAppointment(r.andrewId)}>
                                Appoint {r.name} ({r.andrewId})
                              </Button>
                            ))}
                          {office.data.andrewId ? (
                            <Button variant="outline" onClick={() => setAppointment("")}>
                              Clear appointment
                            </Button>
                          ) : null}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <p>
                            {appointment
                              ? "Make " +
                                appointment +
                                " the Director of ScottyLabs? They will be able to read every committee’s applications."
                              : "Remove this appointment?"}{" "}
                            {office.data.andrewId
                              ? office.data.andrewId + " will lose that access right away."
                              : ""}
                          </p>
                          <Button
                            disabled={appoint.isPending}
                            onClick={() =>
                              appoint.mutate({
                                body: { andrewId: appointment, previous: office.data!.andrewId },
                              })
                            }
                          >
                            Confirm appointment change
                          </Button>
                          <Button variant="outline" onClick={() => setAppointment(null)}>
                            Cancel
                          </Button>
                        </div>
                      )}
                    </>
                  ) : null}
                </section>
                {leaders.isError ? <p role="alert">Could not load the directory.</p> : null}
                {[...new Set(leaders.data?.map((row) => row.section))].map((section) => {
                  const people = leaders.data?.filter((row) => row.section === section) ?? [];
                  return (
                    <details key={section} className="rounded-xl border p-3">
                      <summary className="cursor-pointer font-medium">
                        {section} ({people.length})
                      </summary>
                      <ul className="mt-2 divide-y">
                        {people.map((row) => (
                          <li
                            className="flex flex-wrap justify-between gap-2 py-2 text-sm"
                            key={row.andrewId}
                          >
                            <span>
                              {row.name} ({row.andrewId})
                            </span>
                            <span className="text-muted-foreground">{row.position}</span>
                            {section === "Exec" && !canAppoint ? null : (
                              <Button
                                variant="outline"
                                type="button"
                                disabled={removeLeader.isPending}
                                aria-label={"Remove " + row.name + " from " + section}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      "Remove " +
                                        row.name +
                                        " from " +
                                        section +
                                        "? Existing cycle grants and assignments are managed separately.",
                                    )
                                  )
                                    removeLeader.mutate({
                                      body: { section, andrewId: row.andrewId },
                                    });
                                }}
                              >
                                Remove
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </details>
                  );
                })}
                <details>
                  <summary className="cursor-pointer font-medium">Import or update people</summary>
                  <form
                    className="mt-3 grid gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const lines = draft
                        .trim()
                        .split(/\r?\n/)
                        .filter((line) => line.trim())
                        .map((line) => line.split("|").map((v) => v.trim()));
                      if (
                        !lines.length ||
                        lines.some((row) => row.length !== 4 || row.some((v) => !v))
                      ) {
                        toast.error("Enter four fields on each line.");
                        return;
                      }
                      if (!canAppoint && lines.some(([section]) => section === "Exec")) {
                        toast.error(
                          "Only the Director of ScottyLabs can change the Exec section. Remove those lines and save the rest.",
                        );
                        return;
                      }
                      saveLeaders.mutate({
                        body: {
                          entries: lines.map(
                            ([section = "", position = "", name = "", andrewId = ""]) => ({
                              section,
                              position,
                              name,
                              andrewId,
                            }),
                          ),
                        },
                      });
                    }}
                  >
                    <Label htmlFor="directory-import">Roster entries</Label>
                    <p className="text-sm">
                      One person per line. Use Section | Position | Full name | Andrew ID. Existing
                      entries with the same section and ID will be updated.
                    </p>
                    <Textarea
                      id="directory-import"
                      required
                      rows={5}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                    />
                    <Button type="submit" disabled={!draft.trim() || saveLeaders.isPending}>
                      Save roster
                    </Button>
                  </form>
                </details>
              </CardContent>
            </Card>
          </details>
        ) : null}
      </div>
    </main>
  );
}
