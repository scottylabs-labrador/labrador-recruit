# 15. A cycle nobody applied to can be deleted

Date: 2026-12-23

## Status

Accepted. Haresh asked on 2026-12-23 for "a clean way to delete cycles too", and
was told that real cycles with applications would be archived instead.

## Context

Nothing can delete a recruitment cycle. A cycle created by mistake, or to try the
form out, stays in every list for good. It also keeps its name, so the next real
cycle for that semester has to be called something else.

Every table that belongs to a cycle already cascades from it: openings, forms,
rubrics, invitations, grants, candidate profiles, and through those the
applications, answers and reviews. Two keys refuse instead: a review keeps its
rubric and an answer its form version. So one `DELETE` is stopped in a cycle with
reviews or answers, by accident of order rather than by a rule anybody wrote, and
goes through in one with unanswered applications.

`audit_event` does not cascade. Its scope columns are plain ids with no foreign
key, so that the history survives the thing it describes.

### Options

1. **Delete only while nobody has started an application.**
2. **Delete anything, behind a stronger confirmation.**
3. **Hide instead of delete**, with a `deleted_at` column.

## Decision

**Option 1.**

- `GET /v1/admin/cycles/:cycleId/deletion` says whether the cycle can be deleted,
  why not, and how much would go with it. Counts only, no names.
- `DELETE /v1/admin/cycles/:cycleId` deletes it.
- Both need the `delete` ability on `RecruitmentCycle`, which organization admins
  already hold. The Keycloak bootstrap group does not, and gets a 404.
- **An application or any saved answer blocks it**, including an unsubmitted
  draft. Status does not matter: an open cycle nobody has started may go, and an
  archived one with applications may not.
- **A candidate profile alone does not block it.** One is created when a signed-in
  person opens the applicant pages, so counting it would make any cycle that was
  ever open permanent. The confirmation says how many profiles go.
- The check and the delete share one transaction. It locks the cycle and its
  candidate profiles first, so an application cannot appear in between.
- One `cycle.deleted` audit event records who did it, the cycle's name, status and
  counts.
- The page shows what will go and asks for a second click.

The test cycle in [ADR 0014](0014-developers-view-as-any-role-in-a-sandbox-cycle.md)
holds fictional applications only, so its own reset and delete do not use this
check.

## Consequences

A mistaken cycle can be removed and its name used again.

**Grants and invitations for the cycle are deleted with it.** `docs/data-model.md`
says never to hard-delete a grant, because the history is the audit trail. Here
the `grant.created` and `grant.revoked` audit events remain, and there are no
applications the grants could have exposed.

**Who can see what does not change.**

**A cycle with applications cannot be removed in the product at all.** It is closed
and archived in the usual order. Deleting real applicant records is a retention
question, and needs its own decision.

### Rejected

- **Option 2.** One wrong confirmation would erase a season of student records and
  the decisions made on them, and there is no undo.
- **Option 3.** Every cycle query would have to remember the filter, and the name
  would stay taken, which is half the reason to delete.
