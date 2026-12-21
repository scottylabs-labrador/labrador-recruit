# 10. A director sees which other committees accepted their own applicants

Date: 2026-12-20

## Status

Accepted

## Context

A student can apply to several committees, and by default to any number of them.
Committees decide separately, and results are released together. Without a signal
between them, two committees can both spend a place on one person and find out
only after release. Several people asked for that signal after past cycles.

The decisions list already had one, "Also offered by Design", with two problems.
It conflicted with [product rule 8](../product-rules.md#8-committee-isolation),
which had no exception for it. And it was built by loading every committee's
decisions in the cycle and discarding most of them in application code, which
the same rule forbids.

## Decision

**A director may see the names of other committees that have accepted an
applicant to their own committee, in the same cycle.** This is the one exception
to committee isolation, and it is written into rule 8.

What crosses the boundary is a committee's name and nothing else:

- Only an acceptance. A waitlist, a rejection or a pending decision elsewhere is
  not shown, and neither is the fact that the student applied there.
- No answers, scores, reviews, reviewers, notes or dates from the other
  committee.
- Only for applicants to the director's own committee, and never about the
  director themselves if they also applied.
- Only callers who may read `Decision` for that committee. Reviewers, question
  editors and applicants never receive it.

**The database does the narrowing.** One query starts from the committee's own
submitted applications, is `and()`-ed with the caller's compiled `Application`
rule, and returns pairs of the committee's own application id and an accepting
committee's name. No other row of another committee leaves the database.

**It is live and is never stored or exported.** One endpoint returns it, the
committee's decisions, and the live rankings read it from there. Saved ranking snapshots and the CSV download leave it out,
because a copy would outlast a decision that was later undone.

## Consequences

Directors can talk to each other before release instead of discovering a clash
afterwards.

**It can influence a decision.** A director may pass on somebody because another
committee accepted them, or take them for the same reason. The label is
information for a person, and nothing sorts, filters or decides on it.

**Absence is weak information.** No label means no committee has accepted them
so far. It does not mean they applied nowhere else.

**A committee's acceptances are visible to other directors before release.**
Committees should know that when they record one.

### Rejected

- **Showing every outcome.** A rejection elsewhere would prejudice a separate
  evaluation, and avoiding a double acceptance does not need it.
- **Telling only organization admins.** They would have to relay each clash by
  hand, and they hold no grant to read applicants.
- **Blocking a second acceptance.** That is a verdict shared between committees,
  which product rule 4 rules out. The student chooses between offers.
- **Removing it, to keep rule 8 absolute.** The clash it prevents is one
  people have raised repeatedly.
