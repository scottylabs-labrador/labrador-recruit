# 13. Five roles, and a developer role that expires

Date: 2026-12-21

## Status

Accepted by Haresh on 2026-12-23, as drafted.

## Context

Haresh described the roles he wants:

- **Director of ScottyLabs:** "full ability to read and edit everything, all
  powerful".
- **Director of a committee:** "full ability to read and edit everything within
  their committee".
- **Reviewer:** "only sees the applications they've been assigned".
- **Applicant:** "only sees form".
- **Developer:** "full ability to read and edit everything", a power that "can
  be taken away by the director of scottylabs and will eventually be taken
  away".

He also asked that three named people be made developers.

### What exists

Grants are `permission_grant` rows (`packages/db/src/schema/org.ts`): a user, a
`grant_role` (`org_admin`, `committee_director`, `question_editor`,
`reviewer`), a scope, a team, a cycle, `granted_by`, `expires_at` and
`revoked_at`. A grant is live when it is neither revoked nor expired, checked on
every request with no cache.

| Haresh's role          | Closest today                                                | Gap                                                  |
| ---------------------- | ------------------------------------------------------------ | ---------------------------------------------------- |
| Director of ScottyLabs | the `recruit_director` office, resolved to `org_admin`       | cannot read a single application                     |
| Director of committee  | `committee_director`, one team and one cycle                 | none, beyond the limits kept below                   |
| Reviewer               | `reviewer` plus an assignment; Senior Advisory Board variant | none                                                 |
| Applicant              | no grant                                                     | none; they also see their own submissions and status |
| Developer              | nothing. The Keycloak admin group is bootstrap only          | the whole role                                       |

The details that matter:

- **The Director of ScottyLabs is an office, not a grant row.** One row in
  `recruit_director`, appointed from the leadership list's Exec section by
  `appointDirector` and audited as `leadership.director_changed`. On every
  request, `resolveScopedUser` adds a cycle-independent `org_admin` grant for
  whoever holds it (`apps/server/src/lib/scopedUser.ts`, lines 92–94).
- **`org_admin` cannot read applicant data.** In
  `packages/access-control/src/abilities.ts` it runs cycles, teams, openings,
  the shared questions and rubrics, helps with committee drafts, releases
  decisions, appoints committee directors and edits the leadership list. It has
  no rule for `Application`, `CandidateProfile`, `Review`, `File` or reading a
  `Decision`, and a test asserts that it "still may not read applicant data".
  To read a committee's applicants, the Director would appoint themselves its
  director, which is recorded as `grant.created`. (`docs/authorization.md`
  section 7 says an `org_admin` grant is how an admin reads applicants. The
  code says otherwise.)
- **Senior Advisory Board members** get reviewer standing on seven board teams
  while a cycle is open, closed or reviewing. They may open any submitted
  application on those teams, one at a time, and each opening is logged as
  `assignment.board_started`.
- **The Keycloak group `labrador-recruit-admins`** gives the global `admin`
  role. It creates cycles, teams and openings, reads grants, and may create the
  first `org_admin` grant once (`bootstrapOrgAdmin`). It reads no applicant data.
  `docs/authorization.md` section 7: "Bootstrapping and reading are different
  powers."
- **An organization-wide grant cannot be revoked in the app.** `revokeGrant`
  matches the grant's `cycle_id` to the cycle in the path, so a grant with no
  cycle never matches.

### What a developer who reads everything would mean

Today **nobody** holds standing read access to every committee's applicants:
not the Keycloak admin group, not `org_admin`, not the Director of ScottyLabs.
A developer role as described would give it to a few student developers who are
not recruitment leadership. That reverses the separation above.

For students, it means an essay written for Design is readable by people who
neither direct nor review for Design. They may be the applicant's classmates or
friends. They may be applying to the same committee in the same cycle, and able
to read the reviews of their own application and their competitors'. Product
rule 8 rests on "a Design director has no business reading what somebody wrote
for Tech". For developers, that would stop being true.

"Edit everything" goes further. A developer could change a decision or another
person's review. Product rule 2 promises every aggregate can be rebuilt from the
raw human reviews. A review edited by somebody else still carries the
reviewer's name, so the aggregate would no longer be what that person scored.

Separately, anybody holding production database credentials (Railway, OpenBao)
can already read every row, whatever this ADR decides. That is governed outside
the app. The question here is whether reading becomes an everyday power inside
the app, and how it is recorded.

### Options for the developer

- **A. A developer grant with full access.** A new role, organization-wide. It
  must carry an expiry, is issued and revoked only by the Director of
  ScottyLabs, writes an audit event, and is named in the applicant privacy
  text with its end date. It reads and edits everything, in real cycles too.
- **B. A developer grant without applicant data.** The same grant, expiry and
  audit. It covers configuration across every committee, and everything inside
  the sandbox of [ADR 0014](0014-developers-view-as-any-role-in-a-sandbox-cycle.md),
  including viewing as any role there. When an incident needs real data, the
  Director grants one committee for a few days.
- **C. Developers join the Keycloak admin group.** Changed through Goldador,
  with no expiry and no in-app revocation.

## Decision

**B.** The five roles, mapped as follows.

1. **Director of ScottyLabs.** The office, as today, plus reading across every
   committee: applications, answers, files, profiles, reviews, comparisons of
   reviews, and decisions. They edit all configuration, release decisions, and
   appoint committee directors and developers. Two limits stay. They do not
   rewrite another person's review or an applicant's submitted answers, and
   there is still no ranking across committees (rule 4). The reading comes
   from the office, not from `org_admin`. A backup administrator with an
   `org_admin` grant keeps today's powers and still reads nothing.
2. **Committee director.** Unchanged. "Everything within their committee" stops
   at the same two limits, and at releasing decisions, which stays the
   organization's act.
3. **Reviewer.** Unchanged. Board members stay a kind of reviewer.
4. **Applicant.** Unchanged.
5. **Developer.** A new `grant_role` value, `developer`.
   - **It must expire.** A check constraint requires, for this role:
     organization scope, no team, no cycle, an `expires_at`, and an expiry no
     more than 183 days after `created_at`. Renewing it means issuing a new
     grant, which leaves a record.
   - **Only the Director of ScottyLabs issues or revokes it.** A developer may
     give up their own. The Keycloak admin group, other `org_admin` holders and
     other developers cannot issue one. Revocation needs a new path, because
     `revokeGrant` cannot reach a grant with no cycle. It takes effect on the
     next request, like every grant.
   - **Audited** as `grant.created` and `grant.revoked`, with the role and the
     expiry in the metadata, like every other grant.
   - **It covers:** reading and editing configuration across every committee
     (cycles, teams, openings, form drafts, rubrics, matching policies), and
     everything in a sandbox cycle, including viewing as any role there.
   - **It never covers:** real applications, answers, files, profiles, reviews
     or decisions; issuing or revoking grants; invitations; the leadership list
     or the Director's office; releasing decisions; exports. Each of these is a
     road to the data. Whoever can appoint a committee director can appoint
     themselves. Whoever can edit the leadership list can put themselves in the
     office.
   - **Break-glass.** If an incident needs real data, the Director of
     ScottyLabs grants the developer `committee_director` for the one committee
     and cycle concerned, expiring within 72 hours. The grant action gains an
     expiry field to allow this. It is recorded like any grant.
   - **First proposed holders:** `hareshmu`, `yh4` and `semathew`. Each must
     have signed in once, because a grant references a `user` row. The
     Director of ScottyLabs issues all three, so `granted_by` names the
     Director.
6. **`question_editor` stays.** It is not on Haresh's list, but it is how a
   committee director gets help with questions without showing anyone the
   answers. Without it, the only help a director could give is reviewer access
   to answers. Design principle 6 keeps writing questions, reviewing and
   deciding as separate powers. The interface shows it as a committee helper,
   not as a sixth role.
7. **The Keycloak admin group stays bootstrap only.** Developers need not be
   in it.

**The office becomes the key to everything, so who fills it is tightened.**
Today any `org_admin` may edit the leadership list and appoint the Director,
which under this ADR would let them hand themselves full reading. Appointing
the Director, and editing the Exec section of the list, become the current
Director's act alone, or the Keycloak admin group's while the office is empty.

**Documents that change once this is accepted.** Product rule 8
(`docs/product-rules.md`) needs a sentence saying the Director of ScottyLabs
reads every committee's applicants by holding the office, and a sentence on
break-glass. `docs/authorization.md` sections 2, 5 and 7 and `docs/design.md`
section 4.2 need matching updates. The applicant answer to "Who reads my
application?" in `apps/web/src/routes/recruit.tsx` gains the Director, and says
that a developer can be given one committee's applications for at most three
days in an emergency, with a record kept. This ADR edits none of them.

## Consequences

**Who can see what, after this ADR:**

| Who                        | Real answers and files                  | Reviews         | Decisions                | Configuration              | Can give access                    |
| -------------------------- | --------------------------------------- | --------------- | ------------------------ | -------------------------- | ---------------------------------- |
| Director of ScottyLabs     | every committee                         | every committee | every committee; release | everything                 | directors, developers, break-glass |
| Other `org_admin`          | none                                    | none            | release only             | everything                 | committee directors                |
| Committee director         | own committee                           | own committee   | own committee            | own committee              | question editors, reviewers        |
| Question editor            | none                                    | none            | none                     | own committee's draft form | none                               |
| Reviewer                   | assigned applications                   | own only        | none                     | none                       | none                               |
| Board member               | board teams, each one opened and logged | own only        | none                     | none                       | none                               |
| Applicant                  | own                                     | none            | own, once released       | none                       | none                               |
| Developer                  | none; fictional ones in the sandbox     | sandbox only    | sandbox only             | everything                 | none                               |
| Developer with break-glass | one committee, at most 72 hours         | that committee  | that committee           | everything                 | that committee's helpers           |
| Keycloak admin group       | none                                    | none            | none                     | cycles, teams, openings    | the first `org_admin`              |

Developers can do nearly all their work: fix configuration anywhere, and try
every role on fictional data. What they cannot do is open a real application to
debug it. That needs the Director, and leaves a record. It is slower in an
incident, deliberately.

**The developer power ends on its own.** Nobody has to remember to take it
away. Keeping it means a visible renewal.

**A developer who also holds a committee grant keeps it.** The developer grant
adds nothing to it.

**An `org_admin` can still read one committee by appointing themselves its
director**, which is recorded, as today.

**Break-glass is wider than reading.** `committee_director` can also record
decisions and issue reviewer and question-editor grants, and a grant issued
during break-glass outlives it. Open question 4.

**A migration** adds the enum value (append-only in `enums.ts`) and the check
constraint. The `org_admin` test that asserts no applicant reading stays true;
a new test asserts the office reads, and the denial suite in
`docs/authorization.md` section 9 is needed for the developer role.

### Rejected

- **A, full access for developers.** It gives everyday reading of every essay
  to people outside recruitment leadership, including people who may be
  applying. It lets a developer read the reviews of their own application. And
  it lets anybody holding the role change a review or a decision that a named
  person made. If Haresh chooses it anyway, the minimum is: the expiry and the
  Director-only issuing above; developers kept off any application they are
  the applicant behind; no editing of reviews, answers or decisions; and the
  privacy text naming each developer and the end date.
- **C, the Keycloak admin group.** It collapses bootstrap and reading, has no
  expiry, and only a Goldador change removes it.
- **Giving every `org_admin` full reading.** That hands it to backup and
  bootstrapped administrators too, which is the separation section 7 keeps.
- **Removing `question_editor`.** Postgres cannot drop one enum value without
  rebuilding the type, and directors would lose their only narrow way to
  delegate.

### Open questions for Haresh

1. Do developers need real applicant data for anything other than incidents?
   If so, what, and how often? That is what decides between A and B.
2. What end date should the first three grants carry? A suggestion: no later
   than 31 May 2027, the end of the Spring 2027 rollout.
3. Should the Director of ScottyLabs be able to change a committee's decisions,
   or only read and release them?
4. Should break-glass be a read-only role instead of `committee_director`? That
   is one more enum value.
5. Who holds production database access today, and should that list match the
   developer list?
