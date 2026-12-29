import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button.tsx";
import { FieldHint, Input, Label, Select } from "@/components/ui/field.tsx";
import { $api } from "@/lib/apiClient";
import { refusalMessage } from "@/lib/queryClient";

const DAY = 24 * 60 * 60 * 1000;

/** The server refuses a later end date, and so does the database (ADR 0013). */
const MAX_DAYS = 183;

function dateBox(date: Date) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The end of the semester somebody is most likely adding a developer for. */
export function suggestedEnd(today: Date) {
  const may = new Date(today.getFullYear(), 4, 31);
  const december = new Date(today.getFullYear(), 11, 31);
  const nextMay = new Date(today.getFullYear() + 1, 4, 31);
  // A semester with under a month left is not the one they mean.
  const soon = new Date(today.getTime() + 30 * DAY);
  const end = [may, december, nextMay].find((date) => date > soon) ?? nextMay;
  const latest = new Date(today.getTime() + (MAX_DAYS - 1) * DAY);
  return dateBox(end < latest ? end : latest);
}

export function longDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

type Cycle = { id: string; name: string; status: string };

/**
 * Who has developer access, for anybody who can manage grants, and the controls
 * for the one person who can change it. The server decides both.
 */
export function DeveloperAccess({ canManage, cycles }: { canManage: boolean; cycles: Cycle[] }) {
  const developers = $api.useQuery("get", "/grants/developers", {});
  const [andrewId, setAndrewId] = useState("");
  const [ends, setEnds] = useState(() => suggestedEnd(new Date()));
  const [removing, setRemoving] = useState<string | null>(null);
  const add = $api.useMutation("post", "/grants/developers", {
    onSuccess: (_, request) => {
      setAndrewId("");
      void developers.refetch();
      toast.success(`${request.body.andrewId} now has developer access.`);
    },
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not add this developer. Try again in a moment.")),
  });
  const remove = $api.useMutation("delete", "/grants/developers/{grantId}", {
    onSuccess: () => toast.success("Developer access ended."),
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not end this access. Refresh and try again.")),
    onSettled: () => {
      setRemoving(null);
      void developers.refetch();
    },
  });
  const people = developers.data ?? [];

  return (
    <section aria-labelledby="developer-access" className="space-y-4 text-sm">
      <div>
        <h2 id="developer-access" className="text-lg font-semibold">
          Developer access
        </h2>
        <p className="mt-1 max-w-[65ch] leading-6 text-muted-foreground">
          Developers can change settings on every committee: cycles, questions, rubrics and how
          reviews are matched. They can’t read real applications, reviews or decisions, and they
          can’t give anyone access. Access ends by itself on the date shown.
        </p>
      </div>
      {developers.isError ? (
        <p role="alert">Could not load the list of developers. Refresh to try again.</p>
      ) : null}
      {developers.data && people.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4">
          Nobody has developer access.
        </p>
      ) : null}
      {people.length > 0 ? (
        <ul className="divide-y rounded-xl border border-border bg-card px-4">
          {people.map((person) => (
            <li
              key={person.grantId}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div>
                <strong>
                  {person.name} ({person.andrewId})
                </strong>
                <p className="text-muted-foreground">
                  Ends {longDate(person.expiresAt)}. Added by {person.grantedBy}.
                </p>
              </div>
              {canManage ? (
                removing === person.grantId ? (
                  <div
                    role="group"
                    aria-label={`Confirm ending access for ${person.andrewId}`}
                    className="flex gap-2"
                  >
                    <Button
                      size="sm"
                      disabled={remove.isPending}
                      onClick={() =>
                        remove.mutate({ params: { path: { grantId: person.grantId } } })
                      }
                    >
                      Yes, end it now
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setRemoving(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`End access for ${person.andrewId}`}
                    onClick={() => setRemoving(person.grantId)}
                  >
                    End access
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canManage ? (
        <>
          <form
            className="grid items-start gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              // The whole of the chosen day, on the clock of the person choosing it.
              const expiresAt = new Date(`${ends}T23:59:00`);
              if (Number.isNaN(expiresAt.getTime())) return;
              add.mutate({
                body: { andrewId: andrewId.trim(), expiresAt: expiresAt.toISOString() },
              });
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="developer-id">Andrew ID</Label>
              <Input
                id="developer-id"
                required
                maxLength={32}
                value={andrewId}
                onChange={(event) => setAndrewId(event.target.value)}
              />
              <FieldHint>They need to have signed in to Recruit once.</FieldHint>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="developer-ends">Last day</Label>
              <Input
                id="developer-ends"
                type="date"
                required
                min={dateBox(new Date())}
                max={dateBox(new Date(Date.now() + (MAX_DAYS - 1) * DAY))}
                value={ends}
                onChange={(event) => setEnds(event.target.value)}
              />
              <FieldHint>Six months at most. Add them again to change it.</FieldHint>
            </div>
            <Button
              type="submit"
              className="sm:mt-6"
              disabled={add.isPending || !andrewId.trim() || !ends}
            >
              {add.isPending ? "Adding…" : "Add developer"}
            </Button>
          </form>
          {people.length > 0 ? <EmergencyAccess people={people} cycles={cycles} /> : null}
        </>
      ) : (
        <p className="text-muted-foreground">
          Only the Director of ScottyLabs can add or remove developers.
        </p>
      )}
    </section>
  );
}

/** One committee's real applications, for a developer fixing something, for up to three days. */
function EmergencyAccess({
  people,
  cycles,
}: {
  people: { andrewId: string; name: string }[];
  cycles: Cycle[];
}) {
  const [cycleId, setCycleId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [userId, setUserId] = useState("");
  const [hours, setHours] = useState("24");
  const openings = $api.useQuery(
    "get",
    "/admin/cycles/{cycleId}/openings",
    { params: { path: { cycleId } } },
    { enabled: cycleId !== "" },
  );
  const committee = openings.data?.find((opening) => opening.teamId === teamId);
  const grant = $api.useMutation("post", "/grants", {
    onSuccess: () => {
      toast.success(
        `${userId} can open ${committee?.teamName ?? "the committee"} for ${hours} hours.`,
      );
      setUserId("");
      setTeamId("");
    },
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not give this access. Refresh and try again.")),
  });
  return (
    <details className="rounded-xl border border-border bg-card p-4">
      <summary className="cursor-pointer font-medium">Emergency access to one committee</summary>
      <p className="mt-2 max-w-[65ch] leading-6 text-muted-foreground">
        If something breaks and a developer needs to see real applications to fix it, you can make
        them a director of one committee for up to three days. While it lasts they can read that
        committee’s applications and act as its director. It ends by itself and is recorded.
      </p>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!committee) return;
          grant.mutate({
            body: {
              userId,
              role: "committee_director",
              teamId,
              cycleId,
              expiresInHours: Number(hours),
            },
          });
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="emergency-person">Developer</Label>
          <Select
            id="emergency-person"
            required
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
          >
            <option value="">Choose a developer</option>
            {people.map((person) => (
              <option key={person.andrewId} value={person.andrewId}>
                {person.name} ({person.andrewId})
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="emergency-cycle">Cycle</Label>
          <Select
            id="emergency-cycle"
            required
            value={cycleId}
            onChange={(event) => {
              setCycleId(event.target.value);
              setTeamId("");
            }}
          >
            <option value="">Choose a cycle</option>
            {cycles
              .filter((cycle) => cycle.status !== "archived")
              .map((cycle) => (
                <option key={cycle.id} value={cycle.id}>
                  {cycle.name}
                </option>
              ))}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="emergency-team">Committee</Label>
          <Select
            id="emergency-team"
            required
            disabled={!openings.data}
            value={teamId}
            onChange={(event) => setTeamId(event.target.value)}
          >
            <option value="">Choose a committee</option>
            {openings.data?.map((opening) => (
              <option key={opening.teamId} value={opening.teamId}>
                {opening.teamName}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="emergency-hours">How long</Label>
          <Select
            id="emergency-hours"
            value={hours}
            onChange={(event) => setHours(event.target.value)}
          >
            <option value="24">1 day</option>
            <option value="48">2 days</option>
            <option value="72">3 days</option>
          </Select>
        </div>
        <Button
          type="submit"
          variant="outline"
          className="sm:col-span-2 sm:justify-self-start"
          disabled={grant.isPending || !userId || !committee}
        >
          {grant.isPending ? "Giving access…" : "Give emergency access"}
        </Button>
      </form>
    </details>
  );
}

/** What a developer sees about their own access, and how they hand it back. */
export function DeveloperNotice({ until, onEnded }: { until: string; onEnded: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const giveUp = $api.useMutation("delete", "/me/developer-access", {
    onSuccess: () => {
      toast.success("Your developer access has ended.");
      onEnded();
    },
    onError: (error) =>
      toast.error(refusalMessage(error, "Could not end your access. Refresh and try again.")),
  });
  return (
    <section
      aria-label="Your developer access"
      className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-accent p-5 text-sm"
    >
      <div className="max-w-[62ch]">
        <p className="font-semibold">You have developer access until {longDate(until)}.</p>
        <p className="mt-1 leading-6">
          You can change settings on every committee. Real applications, reviews and decisions stay
          hidden from you.
        </p>
        <Link
          to="/admin/test-cycle"
          className="mt-2 inline-block font-medium text-primary underline underline-offset-4"
        >
          Try any role in the test cycle
        </Link>
      </div>
      {confirming ? (
        <div className="flex gap-2">
          <Button size="sm" disabled={giveUp.isPending} onClick={() => giveUp.mutate({})}>
            Yes, end my access
          </Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>
          Give up access
        </Button>
      )}
    </section>
  );
}
