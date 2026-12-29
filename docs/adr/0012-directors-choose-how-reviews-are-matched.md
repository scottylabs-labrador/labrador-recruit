# 12. Directors choose how reviews are matched

Date: 2026-12-21

## Status

Accepted by Haresh on 2026-12-23, as drafted.

## Context

Haresh asked that assigning reviewers have "a customizable matching system made
by director (like 2 independent async reviews, etc.)".

### What exists

"Distribute reviews" (`apps/web/src/components/DistributeReviews.tsx`, served by
`apps/server/src/services/distributionService.ts`) works like this:

- The director types reviewer Andrew IDs into a text box, every time. The
  server returns a preview and a token. Confirming with that token applies it.
  The token is a seed plus a digest of every input and the plan, so if anything
  changed in between, confirmation is refused.
- Every submitted application (`submitted` or `under_review`) is filled up to
  `recruitment_opening.minimum_reviews`, or 3 when it is unset. The rankings
  page edits the same number as "Required reads per application"
  (`changeRanking` in `rankingService.ts`).
- Existing assignments count toward that target and block the same pair.
  `conflicted` ones block the pair but do not count. Board-only assignments,
  which Senior Advisory Board members start themselves (`boardReviewService.ts`),
  count like any other.
- Applications with the fewest eligible reviewers go first. Each takes the
  least-loaded eligible reviewers. Ties break on a hash of the seed, so a
  preview can be reproduced.
- The applicant is never assigned to their own application.
- On confirmation, reviewers without a grant get one, expiring at the cycle's
  `reviewClosesAt`. Each assignment's `dueAt` is that same deadline. One
  `grant.created` or `assignment.created` audit event is written per row.
  Nothing records the run as a whole.
- It refuses when the review deadline has passed, when there is no published
  rubric, when a reviewer has never signed in, and while expired reviewer grants
  remain.

Two corrections to how this has been described:

- **Nothing marks an assignment `conflicted` yet.** The status exists in
  `assignment_status` and the planner honours it, but only tests set it. A
  reviewer cannot declare a conflict (`docs/authorization.md` section 8 calls
  that a later feature).
- **Reviewers never see each other's reviews, even after submitting.**
  `readPeerReview` is granted to committee directors only
  (`packages/access-control/src/abilities.ts`, line 246). `getAssignment` in
  `reviewService.ts` returns peer reviews only to callers who hold it, and
  `reviewVisibility.test.ts` "keeps peer reviews private after submission".
  `unblindedApplicationIds` is resolved in `scopedUser.ts`, but no rule reads
  it. This is product rule 3. `docs/authorization.md` section 4 still describes
  unblinding on submission, and is out of date.

So "2 independent async reviews" already describes every review here. Each
reviewer works alone, at their own pace, and sees only their own. What a
director cannot choose is **who** reads what. The reviewer list is retyped for
each run, and every reviewer is treated as interchangeable.

### The limit on any design

Matching decides which human reads which application. Product rule 1 forbids a
model or any automated judgment of an applicant, so matching may use only:

- the committee
- who the reviewers are, and the groups the director put them in
- each reviewer's current load, and the existing assignments
- conflicts
- the applicant's identity, and only to keep them off their own application

It never uses what the applicant wrote or uploaded, their GitHub facts, their
preference ranking, any score or recommendation, or any trait of theirs.
"Match reviewers to applicants by interest" is the version of this most likely
to be proposed, because it sounds helpful. It is forbidden, not deferred.

### Options

What a director could set:

- **Reads per application**, set in the distribution panel itself.
- **Reviewer pools**: named lists, such as "Returning" and "New".
- **At least N from a pool** on every application, such as one returning
  reviewer.
- **Keep two reviewers apart**: never on the same application.
- **A load cap**: no reviewer above N assignments in total.
- **A due date** earlier than the review deadline.

Where it could live:

- **A.** Nowhere. Entered for each run, recorded in the audit log.
- **B.** A JSON policy on `recruitment_opening`, one per committee per cycle,
  in a closed vocabulary.
- **C.** A separate, versioned policy table.

## Decision

**B, with all six settings.** It is the same approach as
[ADR 0005](0005-conditional-rule-format.md): structured data in a small closed
vocabulary, validated by one schema in `@recruit/common`.

```ts
interface MatchingPolicy {
  pools: { label: string; reviewerIds: string[] }[]; // up to 10, 200 ids in all
  atLeastFrom: { pool: string; count: number }[]; // e.g. one "Returning" each
  keepApart: [string, string][]; // never on the same application
  maxPerReviewer: number | null; // counts existing work
  dueAt: string | null; // no later than the review deadline
}
```

- **Stored as `recruitment_opening.matching_policy_json`.** It is read and
  changed under the existing `RecruitmentOpening` rule, so a committee's
  director edits their own and nobody else's.
- **Reads per application stays `minimum_reviews`.** The panel edits that
  column. It is not copied into the policy, so the ranking and the matching
  cannot disagree about the target.
- **The planner stays a pure function.** `planDistribution` already is one.
  Its input for an application is `{ applicationId, applicantId }` and nothing
  else, and stays that way. Giving it applicant content would need a visible
  change to its signature, which review would catch.
- **Order of filling.** First `atLeastFrom`, using the least-loaded member of
  each pool. Then the remaining reads, from every pool. `keepApart` and
  `maxPerReviewer` remove candidates. Ties break on the seed, as today.
- **A rule is never relaxed to fill a slot.** The preview reports each
  shortfall by rule, such as "14 applications have no Returning reviewer". The
  director adds reviewers or changes the policy.
- **Not configurable, ever:** no reviewer on their own application, the same
  pair never twice, conflicted pairs blocked, the review deadline, a published
  rubric, reviewers who have signed in, and the cycle statuses distribution
  runs in.
- **The due date is shown, not enforced.** It goes on each new assignment's
  `dueAt`. The review deadline stays the hard limit, and grants still expire at
  it.
- **Audit.** `opening.matching_policy_changed` records the policy before and
  after. Each confirmed run writes one `distribution.applied`, with a digest of
  the policy, the target and the counts, beside the per-row events that exist.
  The token's digest includes the policy, so changing it invalidates a preview.
- **A person still runs every distribution.** It is previewed and confirmed by
  a director. Nothing re-runs by itself when new applications arrive.

No product rule changes. Rule 7 already lists required review counts as
configuration. This adds more configuration of the same kind.

## Consequences

Directors stop retyping reviewer lists, and can make sure every applicant gets a
reader who has done this before.

**Who can see what.** This changes no access to applicant data.

- A committee director sees and edits their own committee's policy, including
  the pool labels.
- Organization admins and the Keycloak admin group see policies, because both
  already read every opening.
- Reviewers see their assignments and the due date. They do not see the policy,
  the pool they are in, or who else reads an application.
- Question editors and applicants see nothing of it.
- Pools hold reviewers' Andrew IDs and nothing else. Being in a pool grants
  nothing. A grant is still issued only at confirmation, and only to a reviewer
  who receives work.

**A pool label is a director's judgment about a staff member.** "New" is mild,
but it is stored and audited. Reviewers cannot see it.

**More rules mean more shortfalls.** A small committee may not be able to meet
every rule. The preview names the rule that failed, and the director decides.

**Board reads count toward the target, as now, but meet a pool rule only if the
board member is in that pool.** Board members keep their own queue and are not
otherwise part of matching.

**A migration on `recruitment_opening`**, which is Track B's table.

### Out of scope

- **An extra read when reviewers disagree.** Product rule 1 allows flagging
  disagreement with a transparent, configured threshold, and allows assigning
  more reviewers. But it reads review scores, which this ADR keeps out of
  matching. It needs its own ADR.
- **Anything about the applicant.** Content, preference, GitHub facts, year,
  major. This is forbidden, not deferred.
- **Declaring conflicts.** A separate feature. Matching already honours
  `conflicted` once something sets it.
- **Reviewers choosing applications.** They would browse applicants they are
  not assigned to, which the access model forbids. Board members are the one
  existing exception, and stay as they are.
- **Pools shared across committees.** Each committee's policy is its own.

### Rejected

- **A, nothing stored.** Directors retype everything, and nothing says what
  rule a committee uses except a trail of audit events.
- **C, a separate table.** Version history beyond the audit log is not needed
  yet, and a new table needs its own scope keys under ADR 0006. Revisit if
  policies should copy from one cycle to the next.
- **Deriving "experienced" from past cycles.** It reads reviews from cycles the
  director may hold no grant for, against rule 5. A label the director sets is
  also easier to explain.
- **An optimiser that finds a "best" plan.** Its choices are hard to explain,
  and it invites inputs beyond the list above.

### Open questions for Haresh

1. Does "2 independent async reviews" ask for anything beyond a target of 2
   reads? Reviews are already independent, and reviewers never see each other's.
2. Should reviewers see which pool they are in?
3. Should the due date stay advisory, or should a late review be refused?
4. Should a committee's policy copy into its next cycle?
5. Should extra reads on disagreement be the next ADR?
