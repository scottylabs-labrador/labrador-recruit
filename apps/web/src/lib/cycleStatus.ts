/** Where a cycle is, and what its next step does, in the words every page uses. */

export type NextStatus = "scheduled" | "open" | "closed" | "reviewing" | "archived";

interface Stage {
  /** Its name in a list of steps. */
  short: string;
  /** The same thing as an answer to "where are we?". */
  name: string;
  next?: { to: NextStatus; button: string; means: string };
}

export const CYCLE_STAGES: Record<string, Stage> = {
  draft: {
    short: "Set up",
    name: "Being set up",
    next: {
      to: "scheduled",
      button: "Schedule it",
      means:
        "This marks setup as finished. Students still can’t see anything. At least one committee needs published questions first, and every committee needs a rubric.",
    },
  },
  scheduled: {
    short: "Scheduled",
    name: "Scheduled",
    next: {
      to: "open",
      button: "Open applications",
      means:
        "Students can see the cycle and apply to every committee you’ve opened below. The opening date has to have arrived, and at least one committee has to be open.",
    },
  },
  open: {
    short: "Open",
    name: "Taking applications",
    next: {
      to: "closed",
      button: "Close applications",
      means: "Nobody can apply or change an application after this. You can’t reopen it.",
    },
  },
  closed: {
    short: "Closed",
    name: "Applications closed",
    next: {
      to: "reviewing",
      button: "Start reviews",
      means: "Reviewers can score applications, and directors can record decisions.",
    },
  },
  reviewing: { short: "Reviews", name: "Being reviewed" },
  decisions_released: {
    short: "Results out",
    name: "Results are out",
    next: {
      to: "archived",
      button: "Archive it",
      means: "Everything stays readable, and nothing in the cycle can change again.",
    },
  },
  archived: { short: "Archived", name: "Archived" },
};

export function cycleStatusName(status: string) {
  return CYCLE_STAGES[status]?.name ?? status.replaceAll("_", " ");
}
