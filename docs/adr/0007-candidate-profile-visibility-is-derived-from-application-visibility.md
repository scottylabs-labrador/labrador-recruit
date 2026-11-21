# 7. Candidate-profile visibility is a resolved set, derived from application visibility

Date: 2026-11-17

## Status

Proposed

## Context

[ADR 0006](0006-team-scope-compiles-from-a-denormalized-column.md) makes team
scope compile by carrying `team_id` on every scoped row, guaranteed by a
composite foreign key. It works for anything that belongs to **one** committee:
an application, a rubric, an assignment, a review.

`candidate_profile` does not. It is a person's whole participation in a cycle,
and the anchor for their common answers. Somebody who applies to Labrador and
Design has one profile and two applications, so there is no single `team_id`
to put on it. The `CandidateProfile` rules were written as if there were
(`teamId`, `applicationId`), so they could not compile: `drizzleWhere` threw
"Unknown column in permission condition". It failed loudly rather than
returning rows, but it failed.

The rule itself is not in doubt. [`data-model.md`](../data-model.md) section 8:
Labrador's director sees "the shared profile, the common response, the Labrador
application", and not the Tech application. So a profile is readable **exactly
when the caller can read at least one of its applications.** The question is
how to compile that, because it depends on rows in a different table.

## Decision

**Resolve the set per request, as `unblindedApplicationIds` is resolved, and
derive it from the compiled `Application` rule rather than restating it.**

```text
resolveScopedUser:
  ability   = defineAbilityFor(caller, with an empty profile set)
  readable  = drizzleWhere(ability, "read", "Application", application)
  visibleCandidateProfileIds =
    SELECT DISTINCT application.candidate_profile_id
    FROM application JOIN candidate_profile ...
    WHERE readable AND candidate_profile.cycle_id = <cycle being acted in>

defineAbilityFor:
  if director or reviewer:
    allow("read", "CandidateProfile", { id: { $in: visibleCandidateProfileIds } })
```

- **Derived, not restated.** The `Application` rule is the one statement of
  which applications a caller reads — a director's teams, a reviewer's
  assignments within their teams. Compiling it is how the profile set is
  built, so anything that widens or narrows application visibility moves the
  profile set with it. A second hand-written query ("profiles behind the
  director's teams") would be a second copy of the rule that decides who reads
  an applicant's essays, and `authorization.md` section 3 forbids exactly that.
- **Not circular.** The ability compiled inside the resolver has an empty
  profile set, and no `Application` rule reads it.
- **Narrowed to the cycle.** A profile belongs to exactly one cycle. The
  `Application` rule is about teams, and `application` has no cycle column,
  so on its own it would also admit last season's applications to the same
  committee. The `AND cycle_id = ...` is a narrowing, never a widening.
- **Gated on role in the builder as well.** Only directors and reviewers get a
  profile rule. The resolver could never hand a question editor a non-empty
  set, but if a resolver bug did, the narrowest grant in the model would still
  not widen.

The result is an ordinary `$in`, so `drizzleWhere(ability, "read",
"CandidateProfile", candidateProfile)` compiles like every other subject, and
the same rule evaluates in the browser.

## Consequences

**One more query per request**, for callers who can read some application, and
none for anybody else: a caller with no `Application` rule short-circuits
before querying. For a director the set is every profile behind their
committee's applications in the cycle — hundreds at ScottyLabs' size. That is
a cheap indexed query and a modest `IN` list. It is not free, and it grows with
the committee.

**Whatever `Application` admits, the profile set admits.** Today a director's
`Application` rule has no status condition, so a profile becomes visible to a
director as soon as somebody starts a **draft** to their committee. That
follows from this ADR by design; whether directors should see drafts at all is
a question about the `Application` rule, not about profiles.

**The common response, its answers, and files referenced by common answers
hang off the profile.** When they get rules, they should key on this same set
(`candidateProfileId: { $in: visibleCandidateProfileIds }`) rather than invent a
second route to the same answer.

**It does not close the cycle gap for applications.** The narrowing above is
local to profiles. The `Application`, `Rubric`, `ReviewAssignment` and `Review`
rules compile from `team_id` alone, so a route that takes its cycle from the
client rather than from the row it is about reaches every cycle's rows for
that committee. That is ADR 0006's own open question, recorded here because
this ADR had to work round it; [ADR 0008](0008-cycle-scope-compiles-from-a-denormalized-column.md)
proposes the fix.

### Rejected

- **An `EXISTS` subquery over the compiled `Application` predicate**, as v1's
  `visibleApplicationWhere`. Equally derived and with no per-request cost,
  but it is not a CASL rule: it cannot run in the browser, and
  `drizzleWhere(…, "CandidateProfile", …)` would have no rule to compile, so
  this one subject would need a second, server-only API. Seam 1 is one
  mechanism for every subject; this would have made it two. The cost argument
  becomes real if a committee's applicant count reaches the thousands, and
  this is the alternative to revisit then.
- **No `CandidateProfile` rule; reach the profile only by joining from a
  visible application.** It fails closed, but authorization becomes the shape
  of each query rather than a rule anyone can read, and it gives the common
  response nothing to key on.
- **A hand-written resolver query** over the director's teams and the
  reviewer's assignments. A restatement of the `Application` rule. Rejected
  for the reason above.
- **Denormalizing a team list onto the profile.** An array column cannot carry
  a foreign key, so it would be exactly the unguaranteed copy ADR 0006 exists
  to prevent.
