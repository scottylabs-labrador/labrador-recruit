# Running a Recruitment Cycle

**The step-by-step guides are on the site itself, under Help (`/help`).** There
is one for each role, with an FAQ: applicant, reviewer, committee director,
Director of ScottyLabs and developer. Send people there. Anyone can open them
without signing in.

Their text lives in one place, [`guides.ts`](../apps/web/src/lib/guides.ts). If
you change a button or a rule, change its sentence in that file in the same pull
request. This page only covers what the guides leave out because it is for
whoever looks after the servers.

## The order things happen in

| Step                 | What it is called on the site | Who moves it on        | What has to be true first                                                                                                   |
| -------------------- | ----------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `draft`              | Being set up                  | Director of ScottyLabs | An opening date, a closing date still ahead, one committee with published questions, and a rubric for every committee       |
| `scheduled`          | Scheduled                     | Director of ScottyLabs | The opening date has come, the closing date has not, and at least one committee is open                                     |
| `open`               | Taking applications           | Director of ScottyLabs | Nothing. Applications also stop by themselves at the closing date                                                           |
| `closed`             | Applications closed           | Director of ScottyLabs | Nothing                                                                                                                     |
| `reviewing`          | Being reviewed                | Director of ScottyLabs | Every application has a decision. Use **Send out results** on the cycle's page, because the ordinary button is refused here |
| `decisions_released` | Results are out               | Director of ScottyLabs | Nothing                                                                                                                     |
| `archived`           | Archived                      | Nobody                 | It is the last step, and nothing in the cycle can change again                                                              |

An organization administrator can do the same, apart from reading applications.
No step can be undone. Each one is checked on the server and written to the audit
log. A cycle's dates never move it on by themselves, although they do stop
applications.

## The first time on a new installation

1. Sign in as somebody in the Keycloak admin group and open **Setup**
   (`/admin/setup`).
2. Choose **Run Recruit**. This works once, and only while nobody runs it.
3. Under **Leadership and saved directors**, add the Director of ScottyLabs to
   the Exec section and choose them. From then on only the current Director can
   choose the next one ([ADR 0013](adr/0013-five-roles-and-a-time-limited-developer-role.md)).

## What the site cannot do yet

- **It sends no email.** Submitting an application queues a message, but the
  worker that would deliver it is not written. Applicants find their results on
  their dashboard, so tell them when results are out.
- **There is no way to set a review deadline.** The server supports one, and
  while a cycle has one, reviewers can edit a review they have submitted until
  then. Without one, submitting a review is final. Directors can still ask for a
  finish-by date when they assign reviewers.
- **Question editors and invitations need the API.** See [`api.md`](api.md).

## Trying things safely

Use the test cycle ([ADR 0014](adr/0014-developers-view-as-any-role-in-a-sandbox-cycle.md)).
It has made-up people, a date you can change, and a way to see the site as any
role. It needs developer access, which the Director of ScottyLabs gives on the
Setup page.
