# 14. Developers view as any role in a sandbox cycle

Date: 2026-12-21

## Status

Accepted by Haresh on 2026-12-23, as drafted. The changeable date was added the
same day, when he asked for "a way to change the 'current date' in test cycles as
dev and dummy cycles to test something through time".

## Context

Haresh asked to "give developers the ability to see what it's like to be in any
other role and test things around in a dummy cycle".

### What exists

- **The demo page.** `apps/web/src/demo.tsx`, served from `demo.html` as its own
  Vite entry, is a scripted tour of four roles with invented people. Its header
  says it has no router, session, server client, analytics or persistence. It
  never calls the API. It shows the shape of each role, but no real form,
  rubric or permission runs in it.
- **The seed.** `packages/db/src/seed.ts` builds one synthetic cycle for local
  development. It empties every table first, and its CLI refuses a database URL
  that looks like production. It cannot run beside real data.
- **A staging deployment**, with its own Keycloak client (`docs/deployment.md`).
- **Nothing in the schema** marks a cycle as a test.

### Why a test cycle on the real teams would leak

A grant names a team and a cycle, but the rules compile to `team_id IN (...)`
alone. `application`, `review_assignment` and `review` carry no `cycle_id`;
[ADR 0008](0008-cycle-scope-compiles-from-a-denormalized-column.md) proposes
adding it, and has not landed. So a developer viewing as Labrador's director
inside a test cycle that uses the real Labrador team would hold a predicate that
matches **real** Labrador applications. Any route that takes its cycle from the
client and does not filter by cycle itself would return them. A sandbox needs
teams of its own.

Other code acts on every cycle in a given status, and would pick up a test cycle
too: board access (`boardOpenings` in `leadershipAccess.ts` gives Senior
Advisory Board members reviewer standing on board teams in any open cycle), the
student catalogue, published forms, the email outbox, and the organization
listings.

### Options

1. **A sandbox cycle in the production database.** Marked by a flag, with its
   own fictional teams and applicants. Developers view it as any role, and the
   view works only there.
2. **Use the staging deployment as the sandbox.** Fictional data, with
   view-as switched on by configuration in staging only.
3. **Extend the demo page.**
4. **Impersonate named people.**

## Decision

**Option 1. One sandbox cycle, apart from real ones by construction rather than
by each query remembering. Developers view it as a role, never as a person, and
only inside it.** It depends on the developer grant in
[ADR 0013](0013-five-roles-and-a-time-limited-developer-role.md).

### Keeping it apart

- **Flags that never change.** `recruitment_cycle.is_sandbox` and
  `team.is_sandbox`, false by default. A trigger refuses any update to either.
  A real cycle can never become a sandbox, or its real applicants would become
  test data.
- **Sandbox cycles recruit only for sandbox teams.** `recruitment_opening`
  carries `is_sandbox` too, tied by composite foreign keys to both its cycle
  and its team, which is ADR 0006's pattern. Postgres refuses a sandbox cycle
  that recruits for a real team, and a real cycle that recruits for a sandbox
  team. Every application, assignment, review and decision reaches its team
  through an opening, so sandbox rows carry sandbox team ids only.
- **There is one sandbox.** A partial unique index allows a single cycle with the
  flag.
- **The sandbox has its own slugs**, such as `sandbox--labrador`. The setup page
  refuses a double hyphen, so no real cycle or team can take one, and the board's
  list of team slugs never matches one.
- **Fictional applicants cannot be real people.** Their `user` ids contain a
  hyphen, which the Andrew ID pattern `^[a-z][a-z0-9]{0,31}$` in
  `cycleAdminService.ts` does not allow. They have no `account` row, so nobody
  signs in as them. Their emails end in `.invalid`, which cannot be delivered.
  Their answers come from the seed's deliberately bland material.
- **Nothing is copied from a real cycle** except forms and rubrics, which hold
  no applicant data. `docs/design.md` section 6.3 already allows copying those.
- **Excluded from every real surface.**
  - The `RecruitmentCycle`, `Team` and `RecruitmentOpening` rules gain
    `isSandbox: false` for every role except developers. Lists then exclude
    the sandbox in SQL, instead of each list remembering to.
  - The student catalogue and `getPublishedForm` show sandbox cycles to
    developers only.
  - `enqueueNotification` writes nothing for a sandbox cycle.
  - There is no export yet. One added later must refuse a sandbox cycle.
  - Invitations are not sent from the sandbox, and only developers and the
    fictional reviewers can be given work in it. A real committee member never
    hears about it.
  - `boardOpenings` filters `is_sandbox = false` explicitly, as well as
    matching slugs.
  - Rankings already belong to one opening, so a sandbox ranking exists only
    inside the sandbox.
- **The developer's own powers in the sandbox name sandbox teams.** ADR 0013
  gives developers everything in a sandbox cycle. Those rules are written as
  `teamId: { $in: sandboxTeamIds }` and `isSandbox: true`, with the team set
  resolved per request like the other id sets. No developer rule has no
  condition.
- **The same status machine and checks as a real cycle**, so what developers
  test is what directors will meet. [ADR 0011](0011-a-cycle-may-open-on-a-date-already-past.md)
  lets it open at once.
- **Reset and delete.** A developer can reset the sandbox to one of three points:
  before applications open, while they are open, or during reviewing. It deletes
  only rows the flags mark, then rebuilds the fictional data. It is audited as
  `sandbox.reset`. A developer can also delete it, audited as `sandbox.deleted`.

### A date that can be changed

- **`recruitment_cycle.clock_offset_seconds`**, zero by default. The sandbox's
  time is the server's time plus this. It keeps ticking, so a deadline a minute
  away is reached in a minute.
- **Only the sandbox can have one.** A check constraint refuses any value but zero
  on a real cycle, so no bug or request can move a real deadline.
- **It decides what is open, closed or due, and nothing else.** Every comparison
  with a cycle's dates goes through one function, `cycleNow`, which adds the
  offset. Audit events, submission times and access expiry keep the real time, so
  the audit log stays true, and moving the date never extends anybody's access.
- **Changing the date does not change the cycle's stage.** In a real cycle nobody's
  clock opens or closes a stage either: the date passes, and an administrator
  presses the button.
- Everybody using the sandbox shares its date. Changes are audited as
  `sandbox.date_changed`.

### Viewing as a role

- **A role, never a person.** A developer chooses committee director, question
  editor or reviewer of one sandbox team, or applicant. Viewing as the Director
  of ScottyLabs is what a developer already sees in the sandbox.
- **Stored on the server.** The choice is a row per developer, such as
  `sandbox_view_as(user_id, role, team_id, started_at)`. It is never read from a
  header the browser sends. On every request, `resolveScopedUser` checks that
  the caller still holds a live developer grant. If they do and a row exists:
  - **in the sandbox cycle**, their grants are **replaced** by one synthetic
    grant for that role, on that sandbox team, in that cycle. Replaced, not
    added to, so they meet the role's limits rather than the union of both.
  - **in any other cycle, or with no cycle**, they hold **no grants**. A
    developer viewing as somebody cannot do real work by accident. They stop
    viewing first.
- **Reviewers need assignments, so the view uses real ones.** Starting to view as
  a reviewer gives the developer up to three fictional applications if they have
  none. They can also distribute more to themselves as the director. Blinding and
  every other rule are the real ones.
- **The applicant view is the developer's own account,** applying in the
  sandbox. While any view is on, the applicant pages show the sandbox instead of
  the current cycle. Other developers can read those answers, so the page says not
  to enter anything real.
- **The guarantee.** Every synthetic grant names a sandbox team, and no real row
  carries one. Even a bug that applied a view in a real cycle would compile to
  a predicate that matches nothing real.

### Audit

- `sandbox.view_as_started` and `sandbox.view_as_stopped`, with the role and
  team.
- Everything done while viewing records the developer as the actor, as always,
  and never a role or a fictional person. A view works only in the sandbox, so
  every event carrying the sandbox's cycle id is test activity, and the start
  and stop events say which role it was done in.

### The demo page stays

It is for people who are not developers: committee members, new directors,
anybody curious. Its value is that it cannot reach the API. The sandbox is where
developers exercise the real code. They are not merged. The demo may drift from
the product, which is acceptable in a tour, because the sandbox is where real
behaviour is checked.

No product rule changes. Rule 6 requires synthetic fixtures, and the sandbox
holds only synthetic data.

## Consequences

**Who can see what:**

| Who                                            | The sandbox                                        |
| ---------------------------------------------- | -------------------------------------------------- |
| Developer with a live grant                    | everything in it, and viewing as any role there    |
| Developer viewing as a role                    | that role's view of it, and nothing in real cycles |
| Director of ScottyLabs                         | nothing, unless open question 1 says otherwise     |
| Committee directors, editors, reviewers, board | nothing; their grants name real teams              |
| Applicants                                     | nothing; it is not listed and cannot be applied to |
| Keycloak admin group                           | nothing                                            |

The other direction is the one that matters. **No view shows a real applicant**,
because no view can name a real team.

Developers see each role's real screens, rules and blinding, on data nobody
wrote.

**A lasting cost to the authorization code.** Three tables gain a flag, and
rules that had no condition gain `isSandbox: false`. Each new organization-wide
list has to go through those rules. If one is missed, sandbox rows show up in a
real list: confusing, but fictional. Real rows cannot show up in the sandbox.

**View-as lives in `resolveScopedUser`**, the most sensitive function here. It
needs the full denial suite of `docs/authorization.md` section 9, plus: a view
in a real cycle grants nothing; a view after the developer grant expires or is
revoked grants nothing; a reset deletes only flagged rows.

**A developer's real grants are suspended while they view.** A developer who
also directs a committee cannot act as its director until they stop viewing.
Stopping needs only the developer grant, so it is always reachable.

**Fictional users stay in `user`.** Harmless, and they can never sign in.

**If Haresh chooses option A in ADR 0013,** developers read real data anyway,
and the sandbox becomes a convenience rather than the thing keeping students'
essays out of view.

**A new subject, `Sandbox`.** Resetting, changing the date and choosing a view are
allowed by the developer grant alone, so they stay reachable while a view has
replaced everything else.

**Migrations** on `recruitment_cycle`, `team` and `recruitment_opening`, all
Track B's, with the composite keys, and the `sandbox_view_as` table.

### Rejected

- **Option 2, staging.** It holds no real applicants, which is the strongest
  separation, and it already exists. But the same build runs in production, so
  staging's guarantee would be a configuration value, and one wrong value in
  production would turn view-as on over real data. ADR 0002 limits password
  sign-in to `NODE_ENV=development` for the same reason. Staging also drifts
  from production's forms and rubrics. It stays the place to test deploys and
  migrations.
- **Option 3, the demo.** It would have to fake every rule, and a fake rule
  that drifted would teach developers the wrong thing.
- **Option 4, impersonating named people.** It shows real data, puts actions
  under somebody else's name in the audit log, and could be pointed at anyone.
- **A sandbox cycle on the real teams.** The leak described above.
- **Editing the sandbox's opening and closing dates instead of its clock.** It
  tests a different cycle each time, and cannot show one cycle moving through its
  dates.
- **One clock setting for the whole site.** It would move real deadlines.
- **Adding the viewed role to the developer's own grants.** They would see the
  union of both, not the role.

### Open questions for Haresh

1. Should the Director of ScottyLabs see and use the sandbox, for example to
   walk a new committee director through it?
2. One shared sandbox, or one per developer?
3. May the sandbox copy a real committee's forms and rubrics, so a developer can
   see them as applicants will?
4. Should committee directors later get a sandbox for training reviewers? That
   needs a way into it that is not the developer grant.
