import { useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { $api } from "@/lib/apiClient";

type Opening = { teamId: string; teamName: string };
type Props = {
  defaults?: { teamId: string; andrewId: string }[];
  cycle: { id: string; name: string };
  openings: Opening[];
  writable: boolean;
};

export function DirectorPicker({ defaults = [], cycle, openings, writable }: Props) {
  const [teamId, setTeamId] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const roster = $api.useQuery("get", "/grants/directors/{cycleId}", {
    params: { path: { cycleId: cycle.id } },
  });
  const lookup = $api.useMutation("post", "/grants/directors/lookup");
  const grant = $api.useMutation("post", "/grants", {
    onSuccess: (_, request) => {
      void roster.refetch();
      toast.success("Director access granted to " + request.body.userId + ".");
      clear();
    },
  });
  function clear() {
    setSelected("");
    setQuery("");
    lookup.reset();
  }
  const team = openings.find((o) => o.teamId === teamId);
  const suggestedId = defaults.find((d) => d.teamId === teamId)?.andrewId;
  const person = lookup.data?.find((p) => p.id === selected);
  const existing = roster.data?.some((row) => row.id === selected && row.teamId === teamId);
  return (
    <>
      {roster.isError ? (
        <p role="alert">Could not load directors. Refresh before assigning anyone.</p>
      ) : null}
      {roster.data?.length ? (
        <ul className="divide-y rounded-lg border bg-card px-4">
          {roster.data.map((row) => (
            <li
              className="flex flex-wrap justify-between gap-2 py-3 text-sm"
              key={row.teamId + ":" + row.id}
            >
              <strong>
                Director of {openings.find((o) => o.teamId === row.teamId)?.teamName ?? "Committee"}
              </strong>
              <span>
                {row.name} ({row.id})
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {writable && openings.length > 0 ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!team || !query.trim() || lookup.isPending || grant.isPending) return;
            setSelected("");
            lookup.mutate({ body: { cycleId: cycle.id, teamId, query: query.trim() } });
          }}
        >
          <p className="text-sm text-muted-foreground">
            Directors can publish questions and manage applicants for their committee in{" "}
            {cycle.name}. Each person must sign in to Recruit once.
          </p>
          <fieldset
            disabled={grant.isPending || lookup.isPending}
            className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
          >
            <div className="grid gap-2">
              <Label htmlFor="director-team">Committee</Label>
              <Select
                id="director-team"
                required
                value={teamId}
                onChange={(e) => {
                  setTeamId(e.target.value);
                  clear();
                  setQuery(defaults.find((d) => d.teamId === e.target.value)?.andrewId ?? "");
                }}
              >
                <option value="">Choose a committee</option>
                {openings.map((o) => (
                  <option key={o.teamId} value={o.teamId}>
                    {o.teamName}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="director-id">Full name or Andrew ID</Label>
              <Input
                id="director-id"
                required
                maxLength={100}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected("");
                  lookup.reset();
                }}
                placeholder="Exact name or ID"
              />
            </div>
            <Button
              variant="outline"
              type="submit"
              disabled={!team || !query.trim() || lookup.isPending}
            >
              {lookup.isPending ? "Searching..." : "Find person"}
            </Button>
          </fieldset>
          {suggestedId && query !== suggestedId ? (
            <Button
              type="button"
              variant="outline"
              disabled={grant.isPending || lookup.isPending}
              onClick={() => {
                clear();
                setQuery(suggestedId);
              }}
            >
              Use suggested Andrew ID ({suggestedId})
            </Button>
          ) : null}
          {lookup.isError ? (
            <p role="alert">Could not search for this person. Check the committee and try again.</p>
          ) : null}
          {grant.isError ? (
            <p role="alert">
              Could not assign this director. Refresh to check existing appointments.
            </p>
          ) : null}
          {lookup.data?.length === 0 ? (
            <p role="status">No match. Check their Andrew ID and ask them to sign in first.</p>
          ) : null}
          {lookup.data?.length ? (
            <fieldset disabled={grant.isPending} className="space-y-2">
              <legend className="text-sm font-semibold">Select a person</legend>
              {lookup.data.map((p) => (
                <label key={p.id} className="flex items-center gap-3 rounded-lg border bg-card p-3">
                  <input
                    type="radio"
                    name="person"
                    value={p.id}
                    checked={selected === p.id}
                    onChange={() => setSelected(p.id)}
                  />
                  {p.name} ({p.id})
                </label>
              ))}
            </fieldset>
          ) : null}
          {existing ? (
            <p role="status">Already a director of this committee.</p>
          ) : person && team ? (
            <Button
              type="button"
              disabled={grant.isPending || !roster.data || roster.isError}
              onClick={() => {
                if (
                  window.confirm(
                    "Grant " +
                      person.name +
                      " (" +
                      person.id +
                      ") director access to " +
                      team.teamName +
                      " for " +
                      cycle.name +
                      "?",
                  )
                )
                  grant.mutate({
                    body: {
                      userId: person.id,
                      teamId,
                      cycleId: cycle.id,
                      role: "committee_director",
                    },
                  });
              }}
            >
              Assign director
            </Button>
          ) : null}
        </form>
      ) : null}
    </>
  );
}
