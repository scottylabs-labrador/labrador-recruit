import type { components } from "@recruit/server/build/swagger";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "react-toastify";

import { ReleaseDecisions } from "@/components/Decisions.tsx";
import { Button } from "@/components/ui/button.tsx";
import { FieldHint, Input, Label, Radio, Select } from "@/components/ui/field.tsx";
import { $api } from "@/lib/apiClient";
import { formatDeadline } from "@/lib/formatDate.ts";
import { refusalMessage } from "@/lib/queryClient";

/** The test cycle's page and the banner shown while seeing it as a role. See ADR 0014. */

type State = components["schemas"]["SandboxState"];
type Cycle = NonNullable<State["cycle"]>;
type Role = components["schemas"]["SandboxRole"];

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const ROLES: { role: Role; name: string; explains: string }[] = [
  {
    role: "applicant",
    name: "Applicant",
    explains: "Apply to a test committee, the way a student does.",
  },
  {
    role: "reviewer",
    name: "Reviewer",
    explains: "Read and score a few made-up applications.",
  },
  {
    role: "committee_director",
    name: "Committee director",
    explains: "Run one committee: its questions, reviewers, ranking and decisions.",
  },
  {
    role: "question_editor",
    name: "Question editor",
    explains: "Write one committee’s questions, and nothing else.",
  },
];

const STAGES = [
  {
    stage: "before",
    name: "Before applications open",
    explains: "Opens in a week. Nobody has applied.",
  },
  {
    stage: "open",
    name: "While applications are open",
    explains: "Twelve made-up students have started or sent an application.",
  },
  {
    stage: "reviewing",
    name: "During reviews",
    explains: "Applications are closed and most reviews are in.",
  },
] as const;

/** What each stage is called here, and the button that moves a cycle out of it. */
const STATUS: Record<string, { name: string; next?: { to: NextStatus; button: string } }> = {
  draft: { name: "Being set up", next: { to: "scheduled", button: "Schedule it" } },
  scheduled: { name: "Waiting to open", next: { to: "open", button: "Open applications" } },
  open: { name: "Taking applications", next: { to: "closed", button: "Close applications" } },
  closed: { name: "Applications closed", next: { to: "reviewing", button: "Start reviews" } },
  reviewing: { name: "Being reviewed" },
  decisions_released: { name: "Results are out" },
  archived: { name: "Archived" },
};
type NextStatus = "scheduled" | "open" | "closed" | "reviewing";

export function roleName(role: Role) {
  return (ROLES.find((entry) => entry.role === role)?.name ?? role).toLowerCase();
}

/** The dates worth jumping to, in the order they happen. */
export function jumps(cycle: Pick<Cycle, "opensAt" | "closesAt" | "reviewClosesAt">) {
  const at = (iso: string | null, shift: number) =>
    iso === null ? null : new Date(Date.parse(iso) + shift);
  const { opensAt, closesAt, reviewClosesAt } = cycle;
  const middle =
    closesAt && reviewClosesAt
      ? new Date((Date.parse(closesAt) + Date.parse(reviewClosesAt)) / 2)
      : null;
  return [
    { name: "The day before it opens", date: at(opensAt, -DAY) },
    { name: "Just after it opens", date: at(opensAt, HOUR) },
    { name: "An hour before it closes", date: at(closesAt, -HOUR) },
    { name: "Just after it closes", date: at(closesAt, HOUR) },
    { name: "Halfway through reviews", date: middle },
    { name: "After reviews are due", date: at(reviewClosesAt, HOUR) },
  ].flatMap(({ name, date }) => (date === null ? [] : [{ name, date }]));
}

/**
 * Starting and stopping a view.
 *
 * Both change what every other page may show, so nothing already loaded can be
 * kept. They go by way of the test cycle's own page, which loads the same for
 * every role, because a page left open would ask again for something its new
 * role cannot have and report an error.
 */
function useView() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const settle = async () => {
    await navigate({ to: "/admin/test-cycle" });
    await queries.resetQueries();
  };
  const start = $api.useMutation("put", "/sandbox/view", {
    onSuccess: async (state, { body }) => {
      await settle();
      if (body.role === "applicant") await navigate({ to: "/recruit" });
      else if (body.role === "reviewer") await navigate({ to: "/review" });
      else if (state.cycle)
        await navigate({
          to: "/admin/cycles/$cycleId/forms",
          params: { cycleId: state.cycle.id },
        });
    },
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not switch roles. Refresh and try again.")),
  });
  const stop = $api.useMutation("delete", "/sandbox/view", {
    onSuccess: settle,
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not switch back. Refresh and try again.")),
  });
  return { start, stop };
}

const PANEL = "mt-6 rounded-2xl border border-border bg-card p-5 text-sm sm:p-6";

export function TestCyclePage({ state }: { state: State }) {
  const { cycle, view } = state;
  return (
    <>
      <p className="mt-3 max-w-[62ch] leading-7 text-muted-foreground">
        A practice cycle where every person and answer is made up. Real cycles, applicants and
        emails are never affected. Every developer shares it.
      </p>
      {cycle === null ? (
        <StartOver exists={false} />
      ) : (
        <>
          <SeeItAs cycle={cycle} view={view} />
          <ChangeDate cycle={cycle} />
          {view === null ? <Stage cycle={cycle} /> : null}
          <StartOver exists />
          <DeleteTestCycle />
        </>
      )}
    </>
  );
}

function SeeItAs({ cycle, view }: { cycle: Cycle; view: State["view"] }) {
  const { start, stop } = useView();
  const [role, setRole] = useState<Role>(view?.role ?? "applicant");
  const [teamId, setTeamId] = useState(view?.teamId ?? cycle.teams[0]?.id ?? "");
  return (
    <section aria-labelledby="see-as" className={PANEL}>
      <h2 id="see-as" className="text-xl font-semibold">
        See it as someone else
      </h2>
      <p className="mt-1 max-w-[62ch] leading-6 text-muted-foreground">
        Pick a role to use the site exactly as they would. Your own access, including any real
        committee you work on, is paused until you stop.
      </p>
      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          start.mutate({ body: role === "applicant" ? { role } : { role, teamId } });
        }}
      >
        <fieldset>
          <legend className="font-medium">Role</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {ROLES.map((entry) => (
              <label
                key={entry.role}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 has-checked:border-primary has-checked:bg-accent"
              >
                <Radio
                  name="role"
                  className="mt-0.5"
                  value={entry.role}
                  checked={role === entry.role}
                  onChange={() => setRole(entry.role)}
                />
                <span>
                  <span className="block font-medium">{entry.name}</span>
                  <span className="text-muted-foreground">{entry.explains}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {role === "applicant" ? (
          <p className="mt-3 text-muted-foreground">
            You’ll apply as yourself. Other developers can read what you write, so don’t enter
            anything real.
          </p>
        ) : (
          <div className="mt-3 grid max-w-xs gap-1.5">
            <Label htmlFor="view-team">Committee</Label>
            <Select
              id="view-team"
              value={teamId}
              onChange={(event) => setTeamId(event.target.value)}
            >
              {cycle.teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={start.isPending || stop.isPending}>
            {start.isPending
              ? "Switching…"
              : `See it as a${role === "applicant" ? "n" : ""} ${roleName(role)}`}
          </Button>
          {view ? (
            <Button
              type="button"
              variant="outline"
              disabled={start.isPending || stop.isPending}
              onClick={() => stop.mutate({})}
            >
              Go back to being yourself
            </Button>
          ) : null}
        </div>
      </form>
      {view ? null : (
        <p className="mt-4 max-w-[62ch] leading-6 text-muted-foreground">
          Want to see it as the Director of ScottyLabs? You already do. Without a role you can run
          the whole test cycle: change{" "}
          <Link
            to="/admin/cycles/$cycleId/forms"
            params={{ cycleId: cycle.id }}
            className="font-medium text-primary underline underline-offset-4"
          >
            its questions and committees
          </Link>
          , and release its results below.
        </p>
      )}
    </section>
  );
}

function ChangeDate({ cycle }: { cycle: Cycle }) {
  const queries = useQueryClient();
  const [typed, setTyped] = useState("");
  const change = $api.useMutation("put", "/sandbox/date", {
    onSuccess: async (state) => {
      setTyped("");
      // Every open or closed button on every page can be different now.
      await queries.resetQueries();
      if (state.cycle)
        toast.success(
          state.cycle.dateChanged
            ? `It’s now ${formatDeadline(state.cycle.now, state.cycle.timeZone)} in the test cycle.`
            : "The test cycle is back on today’s date.",
        );
    },
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not change the date. Refresh and try again.")),
  });
  const go = (date: Date | null) =>
    change.mutate({ body: { date: date === null ? null : date.toISOString() } });
  const short = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: cycle.timeZone,
  });
  return (
    <section aria-labelledby="test-date" className={PANEL}>
      <h2 id="test-date" className="text-xl font-semibold">
        Change the date
      </h2>
      <p className="mt-2 text-base">
        In the test cycle it’s <strong>{formatDeadline(cycle.now, cycle.timeZone)}</strong>
        {cycle.dateChanged ? "." : ", the same as the real date."}
      </p>
      <p className="mt-1 max-w-[62ch] leading-6 text-muted-foreground">
        Jump ahead or back to see what opens, closes or comes due. Real cycles always use the real
        date.
      </p>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {jumps(cycle).map(({ name, date }) => (
          <li key={name}>
            <Button
              type="button"
              variant="outline"
              className="h-auto w-full justify-between gap-3 py-2 text-left whitespace-normal"
              disabled={change.isPending}
              onClick={() => go(date)}
            >
              <span>{name}</span>
              <span className="shrink-0 font-normal text-muted-foreground">
                {short.format(date)}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const date = new Date(typed);
          if (Number.isNaN(date.getTime())) return;
          go(date);
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="test-date-exact">Or pick a date and time</Label>
          <Input
            id="test-date-exact"
            type="datetime-local"
            required
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        <Button type="submit" variant="outline" disabled={change.isPending || typed === ""}>
          Go to this date
        </Button>
        {cycle.dateChanged ? (
          <Button type="button" disabled={change.isPending} onClick={() => go(null)}>
            Back to today
          </Button>
        ) : null}
      </form>
    </section>
  );
}

/** Dates pass on their own, but somebody still presses the button, as in a real cycle. */
function Stage({ cycle }: { cycle: Cycle }) {
  const queries = useQueryClient();
  const status = STATUS[cycle.status];
  const next = status?.next;
  const params = { path: { cycleId: cycle.id } };
  const move = $api.useMutation("post", "/admin/cycles/{cycleId}/transition", {
    onSuccess: async () => {
      await queries.resetQueries();
      toast.success("The test cycle moved to its next step.");
    },
    onError: (error) =>
      toast.error(
        refusalMessage(
          error,
          "It can’t move on yet. Check the date above and that each committee is open.",
        ),
      ),
  });
  return (
    <section aria-labelledby="test-stage" className={PANEL}>
      <h2 id="test-stage" className="text-xl font-semibold">
        Move it along
      </h2>
      <p className="mt-2 text-base">
        Right now: <strong>{status?.name ?? cycle.status}</strong>
      </p>
      <p className="mt-1 max-w-[62ch] leading-6 text-muted-foreground">
        Changing the date doesn’t do this for you. As in a real cycle, a person decides when to move
        to the next step.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {next ? (
          <Button
            type="button"
            disabled={move.isPending}
            onClick={() => move.mutate({ params, body: { status: next.to } })}
          >
            {move.isPending ? "Moving…" : next.button}
          </Button>
        ) : null}
        <Link to="/admin/setup" className="font-medium text-primary underline underline-offset-4">
          Open or close one committee in setup
        </Link>
      </div>
      {cycle.status === "reviewing" || cycle.status === "decisions_released" ? (
        <ReleaseDecisions cycleId={cycle.id} name={cycle.name} />
      ) : null}
    </section>
  );
}

function StartOver({ exists }: { exists: boolean }) {
  const queries = useQueryClient();
  const [stage, setStage] = useState<(typeof STAGES)[number]["stage"]>("open");
  const [confirming, setConfirming] = useState(false);
  const reset = $api.useMutation("post", "/sandbox/reset", {
    onSuccess: async () => {
      setConfirming(false);
      await queries.resetQueries();
      toast.success(exists ? "The test cycle was started over." : "The test cycle is ready.");
    },
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not make the test cycle. Try again in a moment.")),
  });
  const run = () => reset.mutate({ body: { stage } });
  return (
    <section aria-labelledby="start-over" className={PANEL}>
      <h2 id="start-over" className="text-xl font-semibold">
        {exists ? "Start over" : "Make the test cycle"}
      </h2>
      <p className="mt-1 max-w-[62ch] leading-6 text-muted-foreground">
        {exists
          ? "Throws away everything done in it and makes a fresh one, back on today’s date."
          : "It comes with two committees, their questions, reviewers and applicants."}
      </p>
      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (exists) setConfirming(true);
          else run();
        }}
      >
        <fieldset disabled={reset.isPending}>
          <legend className="font-medium">Where should it start?</legend>
          <div className="mt-2 grid gap-2">
            {STAGES.map((entry) => (
              <label key={entry.stage} className="flex cursor-pointer items-start gap-3">
                <Radio
                  name="stage"
                  className="mt-0.5"
                  value={entry.stage}
                  checked={stage === entry.stage}
                  onChange={() => setStage(entry.stage)}
                />
                <span>
                  <span className="font-medium">{entry.name}.</span>{" "}
                  <span className="text-muted-foreground">{entry.explains}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {confirming ? (
          <div role="group" aria-label="Confirm starting over" className="mt-4">
            <p>This also ends the role any other developer is trying right now.</p>
            <div className="mt-2 flex gap-2">
              <Button type="button" disabled={reset.isPending} onClick={run}>
                {reset.isPending ? "Starting over…" : "Yes, start over"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={reset.isPending}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="submit"
            variant={exists ? "outline" : "default"}
            className="mt-4"
            disabled={reset.isPending}
          >
            {exists ? "Start over…" : reset.isPending ? "Making it…" : "Make the test cycle"}
          </Button>
        )}
      </form>
    </section>
  );
}

function DeleteTestCycle() {
  const queries = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const remove = $api.useMutation("delete", "/sandbox", {
    onSuccess: async () => {
      await queries.resetQueries();
      toast.success("The test cycle was deleted.");
    },
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not delete the test cycle. Refresh and try again.")),
  });
  return (
    <section aria-labelledby="delete-test" className={PANEL}>
      <h2 id="delete-test" className="text-xl font-semibold">
        Delete it
      </h2>
      <FieldHint className="mt-1">You can make a new one at any time.</FieldHint>
      {confirming ? (
        <div role="group" aria-label="Confirm deleting the test cycle" className="mt-3 flex gap-2">
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate({})}
          >
            {remove.isPending ? "Deleting…" : "Yes, delete it"}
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
      ) : (
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          onClick={() => setConfirming(true)}
        >
          Delete the test cycle…
        </Button>
      )}
    </section>
  );
}

/** On every page while a role is on, so nobody takes a made-up student for a real one. */
export function ViewingBanner({
  testCycle,
}: {
  testCycle: components["schemas"]["TestCycleSurface"];
}) {
  const { stop } = useView();
  const { view } = testCycle;
  if (view === null) return null;
  return (
    <aside
      aria-label="Test cycle"
      className="border-b border-warning-border bg-warning-subtle text-sm text-warning"
    >
      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-8">
        <p>
          <strong>
            You’re seeing the test cycle as {view.role === "applicant" ? "an" : "a"}{" "}
            {roleName(view.role)}
            {view.teamName ? ` for ${view.teamName}` : ""}.
          </strong>{" "}
          Everyone here is made up. It’s {formatDeadline(testCycle.now, testCycle.timeZone)}.
        </p>
        <div className="flex items-center gap-4">
          <Link to="/admin/test-cycle" className="font-medium underline underline-offset-4">
            Change role or date
          </Link>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={stop.isPending}
            onClick={() => stop.mutate({})}
          >
            Stop
          </Button>
        </div>
      </div>
    </aside>
  );
}
