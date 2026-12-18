# 8. Cycle scope compiles from a denormalized column, the same way team scope does

Date: 2026-11-21

## Status

Proposed

## Context

A grant names a team **and a cycle**. A Labrador director for Spring 2027 is
not Labrador's director for Fall 2026, and `authorization.md` section 9
requires "grant for a different cycle — expect 404".

Today, the cycle is applied in exactly one place: `resolveScopedUser(user,
cycleId)` chooses which grants apply. The rules themselves compile to
`team_id IN (...)`, and `application`, `rubric`, `review_assignment` and
`review` carry no `cycle_id`, so the predicate cannot say which cycle. The
outcome depends on where the route took its `cycleId` from:

- **From the row** (`cycleOf(formId)` in the form-authoring controller): the
  resolver applies only that cycle's grants, and a Fall 2026 row is invisible
  to a Spring 2027 grant. Correct.
- **From the client** (`GET /cycles/:cycleId/applications`, the obvious shape
  for #24's list): the caller names the cycle their grant is for, and the
  compiled predicate then matches the committee's rows from **every** cycle,
  including ones where the caller holds no grant at all.

So cycle isolation is call-site discipline: always derive the cycle from the
row, and filter lists by cycle explicitly. That is the failure mode
[ADR 0006](0006-team-scope-compiles-from-a-denormalized-column.md) rejected
for team scope. The call site that forgets looks exactly like the ones that
don't, and it passes every test whose fixture has one cycle, which is nearly
all of them.

The same gap affects per-request id sets. `assignedApplicationIds` and
`unblindedApplicationIds` are compiled into `Application` and `Review` rules;
resolving them without checking the application's candidate profile cycle lets
a reviewer reuse an old-cycle assignment or submission while acting in a new
cycle for the same team.

## Decision

**Carry `cycle_id` on every team-scoped table, guaranteed by the same
composite foreign keys that already guarantee `team_id`, and add
`cycleId: user.cycleId` to every team-scoped condition.**

Until that shared schema migration lands, resolve cross-row id sets only through
their application's `candidate_profile` and constrain
`candidate_profile.cycle_id = cycleId` in that same SQL query. With no cycle in
scope, these sets are empty. This is the interim implementation for assignment
and unblinding ids; it does not replace the schema decision above or remove the
need for list services to add an explicit cycle filter.

```text
recruitment_opening   UNIQUE (id, team_id, cycle_id)            -- parent key
application           (opening_id, team_id, cycle_id)   -> recruitment_opening
rubric                (opening_id, team_id, cycle_id)   -> recruitment_opening
review_assignment     (application_id, team_id, cycle_id) -> application
review                (assignment_id, ..., team_id, cycle_id) -> review_assignment
form                  already carries cycle_id; tie it to its opening the same way
```

```ts
const scope = { teamId: { $in: directs }, cycleId: user.cycleId };
can(["read", "update"], "Application", scope);
```

- The guarantee and the reasoning are ADR 0006's, unchanged. A copy that code
  maintains is a leak waiting for one careless insert; a copy a composite key
  ties to its parent is a row Postgres refuses.
- **No cycle, no applicant data.** With `user.cycleId` null the condition is
  `cycle_id IS NULL`, which no row satisfies, because the column is
  `NOT NULL`. Organization surfaces that act outside any cycle never reach
  applicant rows by accident.
- **A cycle-independent grant** (`cycle_id IS NULL` on the grant) still
  applies in whichever cycle is being acted in, as today. The condition is
  about the _row's_ cycle, which is always the context cycle.
- A row's cycle can no longer disagree with its opening's, so "derive the cycle
  from the row" becomes a convenience for single-row routes rather than the
  only thing standing between a list route and every past season.

## Consequences

**A migration on Track A's `application` table**, with a backfill from its
opening, using the hand-ordered pattern of 0001 and 0002. That is the reason
this is Proposed rather than done: the table is not Track B's to change
unilaterally. Migration 0002 is unmerged, so the review-side columns can be
folded into it rather than becoming a 0003.

**Every Tier-2 call site must pass `cycleId` as well as `teamId`.** Since the
`requirePresentFields` matcher, a subject that omits a field a rule names is
denied, so a call site that forgets `cycleId` fails closed: a 404 in a test,
not a leak. `formAuthoringService` passes `{ teamId }` today and would pass
`{ teamId, cycleId }`.

**One more column and index per scoped table.** Accepted, for the same reason
the team column was.

**`CandidateProfile` needs no change.** It already carries `cycle_id`, and
[ADR 0007](0007-candidate-profile-visibility-is-derived-from-application-visibility.md)
narrows its set to the context cycle by hand. Under this ADR the `Application`
predicate it compiles would carry the cycle itself, and that narrowing becomes
belt-and-braces.

### Rejected

- **Keep "derive the cycle from the row" as a rule.** It is correct where it
  is followed, and it is exactly the property ADR 0006 refused to leave to
  discipline. A list route has no row to derive from.
- **Key rules on opening ids** (`openingId: { $in: <openings for my teams in
this cycle> }`). An opening is precisely (team, cycle), so it would work.
  But it needs another per-request query to enumerate openings, it replaces a
  legible condition with an opaque id list, and `review_assignment` and
  `review` would still need a denormalized `opening_id` with its own
  composite keys. Same migration cost, less legible rule.
- **A second predicate joined at the call site.** ADR 0006's rejected
  alternative, for the same reason.
