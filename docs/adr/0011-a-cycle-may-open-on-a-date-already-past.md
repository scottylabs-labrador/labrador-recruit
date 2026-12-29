# 11. A cycle may open on a date already past

Date: 2026-12-21

## Status

Accepted by Haresh on 2026-12-23, as drafted.

## Context

Haresh asked that administrators "be able to create cycles that start earlier
than the current day". Today they cannot, and the refusal sits in two places.

- **The browser.** The create form in `apps/web/src/routes/admin/setup.tsx`
  refuses an opening time that is not in the future ("Choose an opening date
  and time in the future"). Its year field also has a minimum of the current
  year. `createCycle` in
  `apps/server/src/services/cycleAdminService.ts` checks neither. It accepts a
  past `opensAt` and checks only that the window closes after it opens.
- **The status machine.** `transitionCycle`, in the same file, refuses Draft →
  Scheduled unless `opensAt` is set and still in the future (lines 573–578).
  Scheduled → Open then requires that time to have arrived (lines 593–596).
  `docs/design.md` section 6.2 defines Scheduled as "configuration final,
  opening date in the future".

So a cycle created through the API with a past date is stuck in Draft. So is a
cycle whose opening date passes while it is still a draft. Nothing can edit a
cycle's dates after creation, so the only way out is a new cycle.

Nothing opens a cycle on its own. The worker drains the email outbox and nothing
else. Scheduled → Open is always somebody pressing a button, so Scheduled
already means "ready, waiting for an administrator", whatever the date.

The steps today, which any option has to fit:

1. **Draft → Scheduled.** A future opening date, at least one published
   committee form in the cycle, and an active rubric with criteria for every
   opening that is not closed (`requireRubrics`).
2. **Each opening, Draft → Open** (`transitionOpening`). The cycle is Scheduled
   or Open, the cycle's and the opening's opening times have arrived, neither
   closing time has passed, and the opening has a published form and a rubric.
3. **Scheduled → Open.** The opening time has arrived, the closing time has not
   passed, at least one opening is open, and `requireRubrics` passes again.

Two other rules read the date. `rubricLocked` in `teamRubricService.ts` locks a
committee's rubric once the cycle leaves Draft, unless it is Scheduled with a
future opening date. `formAuthoringService.ts` lets the shared questions change
only while the cycle is Draft or Scheduled.

### Options

1. **Accept a past date when scheduling.** Draft → Scheduled checks that
   `opensAt` is set, not that it is in the future. Steps 2 and 3 are unchanged.
2. **Let a Draft go straight to Open** once its date has passed and its forms
   and rubrics are published.
3. **Schedule and open in one action.** Scheduling with a past date opens every
   ready opening and the cycle in one transaction.
4. **Clamp the date.** The server replaces a past `opensAt` with the current
   time.

## Decision

**Option 1. A cycle may be created and scheduled with an opening date that has
already passed.**

- The create form stops refusing a past opening time, and the year field loses
  its minimum. In place of the refusal, the form says: "This date has passed.
  Applications start when you open the cycle."
- Draft → Scheduled requires `opensAt` to be set. It no longer requires it to
  be in the future.
- Scheduled means "configuration final, waiting to be opened". The opening date
  may be past or future. `docs/design.md` section 6.2 changes to say so.

These checks stay:

- `closesAt` after `opensAt`, in `validateWindow` and in the
  `recruitment_cycle_window_ck` constraint.
- At least one published committee form before scheduling.
- `requireRubrics` before scheduling and opening the cycle, and for each
  opening before that opening opens.
- Scheduled → Open still needs the opening time to have arrived. With a past
  date, it has.
- At least one open opening before the cycle opens.
- **Closing not already passed.** Checked today at Scheduled → Open and when an
  opening opens. It is added to Draft → Scheduled as well. Today a future
  opening date implies a future closing date, and once the date may be past it
  no longer does. A cycle whose whole window has passed is refused when it is
  scheduled, not one step later.

No product rule changes. `docs/product-rules.md` says nothing about dates being
in the future.

## Consequences

An administrator can set up a cycle late, or rescue a draft whose date slipped,
without making a new one.

**The opening date stops meaning "when applications started".** With a past
date, nobody could apply until somebody opened the cycle. The
`cycle.status.changed` audit event records the real moment. Where the date is
shown to applicants, an open cycle should read "open now", not a past date.

**Rubrics lock as soon as such a cycle is scheduled.** `rubricLocked` treats a
Scheduled cycle with a past date as open. `requireRubrics` already insists every
rubric is published by then, so nothing half-written is locked. But directors
lose the gap between scheduling and opening in which they could still edit.

**The shared questions lock when the cycle opens, as today.** Scheduling with a
past date does not lock them.

**A wrong date is easier to enter.** The browser no longer stops somebody typing
last year by mistake. The note on the form and the closing-date check are the
only guards. A cycle whose closing date has passed is still refused.

**Who can see what does not change.** Applicants can still apply only while the
cycle is Open and the server clock is inside the window. A past date never lets
anybody in before an administrator opens the cycle.

### Rejected

- **Option 2, Draft → Open.** It adds a second legal move out of Draft, which
  `isLegalCycleTransition` and its tests forbid today. It also cannot work
  alone. An opening can open only once its cycle is Scheduled or Open, and the
  cycle can open only with an open opening, so one of those checks would have
  to go.
- **Option 3, schedule and open together.** It opens every committee at once,
  including ones that are not ready, and one failure undoes all of them. Two
  steps let each committee open when it is ready.
- **Option 4, clamping.** It silently rewrites a date somebody chose, and the
  record no longer shows what they entered.
- **Keeping the rule and adding a way to edit dates.** Worth having anyway, but
  it does not let a cycle start in the past.

### Open questions for Haresh

1. Is the need to open a cycle whose announced date has passed, or to record a
   cycle that has already finished? The second is an import. This ADR refuses
   it, because the closing date would have passed.
2. Should there be a limit on how far back the opening date may be?
3. Should a Draft cycle also get a way to change its dates?
