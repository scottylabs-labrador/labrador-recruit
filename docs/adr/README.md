# Architecture Decision Records

A record of decisions that would otherwise be reopened by accident, with the
reasoning and the costs we accepted.

## When to write one

Write an ADR when the decision is **load-bearing**: it changes the database
schema, the authorization model, the API shape, a product rule, or a dependency
other workstreams build against. Write it **before** building on top of the
decision, not after.

Do **not** write one for a local, reversible choice. Make it, and say in the
pull request that you made it. `docs/design.md` section 13 lists what is
deliberately left to the builder.

## Format

Number sequentially. Filename is `NNNN-short-kebab-title.md`. Keep it to one
page.

```markdown
# N. The decision, as a sentence

Date: YYYY-MM-DD

## Status

Proposed | Accepted | Superseded by [ADR-M](NNNN-....md)

## Context

What forced the decision. The constraint, the conflict, or the thing that broke.
Include what the alternatives were and who asked for what.

## Decision

What we are doing. Present tense, specific enough to check code against.

## Consequences

What this makes easier, and — more importantly — what it makes worse. State the
costs plainly. An ADR that lists only benefits is advocacy, not a record, and
the next person needs to know what you knew.

Name the alternatives you rejected and why, so they are not re-proposed from
scratch.
```

Superseding an ADR does not mean editing it. Write a new one, and change the old
one's status to point at it. The history of what we believed is part of the
record.

## Index

| #                                                                                   | Decision                                                                            | Status   |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------- |
| [0001](0001-keep-express-tsoa-over-fastify-ts-rest.md)                              | Keep Express 5 + tsoa rather than adopting Fastify + ts-rest                        | Accepted |
| [0002](0002-keycloak-for-everyone-and-grants-in-the-database.md)                    | Keycloak for everyone, with authorization in the database                           | Accepted |
| [0003](0003-carry-over-the-product-rules.md)                                        | Carry over the no-AI-evaluation product rules, add committee isolation              | Accepted |
| [0004](0004-railway-and-cloudflare-r2.md)                                           | Deploy on Railway, store applicant files in Cloudflare R2                           | Accepted |
| [0005](0005-conditional-rule-format.md)                                             | A small closed vocabulary for conditional visibility rules                          | Accepted |
| [0006](0006-team-scope-compiles-from-a-denormalized-column.md)                      | Team scope compiles from a denormalized column, guaranteed by a composite key       | Accepted |
| [0007](0007-candidate-profile-visibility-is-derived-from-application-visibility.md) | Candidate-profile visibility is a resolved set, derived from application visibility | Proposed |
| [0008](0008-cycle-scope-compiles-from-a-denormalized-column.md)                     | Cycle scope compiles from a denormalized column, the same way team scope does       | Proposed |
| [0009](0009-answer-limits-count-characters-or-words.md)                             | An answer limit counts characters or words, chosen per question                     | Accepted |
| [0010](0010-directors-see-which-committees-accepted-their-applicants.md)            | A director sees which other committees accepted their own applicants                | Accepted |
| [0011](0011-a-cycle-may-open-on-a-date-already-past.md)                             | A cycle may open on a date already past                                             | Accepted |
| [0012](0012-directors-choose-how-reviews-are-matched.md)                            | Directors choose how reviews are matched                                            | Accepted |
| [0013](0013-five-roles-and-a-time-limited-developer-role.md)                        | Five roles, and a developer role that expires                                       | Accepted |
| [0014](0014-developers-view-as-any-role-in-a-sandbox-cycle.md)                      | Developers view as any role in a sandbox cycle                                      | Accepted |
| [0015](0015-a-cycle-nobody-applied-to-can-be-deleted.md)                            | A cycle nobody applied to can be deleted                                            | Accepted |

Decisions each workstream still owes an ADR for, from
[`workstreams.md`](../workstreams.md):

- **C** — whether password sign-in survives for local development, or is
  replaced by a seeded-session script.
- **L** — the email provider, and the retry and backoff policy.
- **M** — the origin layout: one public origin with Caddy proxying the API, or
  two hosts under `scottylabs.org`.
