/**
 * The cycle lifecycle. Keep transitions explicit so the UI and service can
 * reject skipped states before an audited mutation is attempted.
 */
export const CYCLE_STATUSES = [
  "draft",
  "scheduled",
  "open",
  "closed",
  "reviewing",
  "decisions_released",
  "archived",
] as const;

export type CycleStatus = (typeof CYCLE_STATUSES)[number];

const NEXT_STATUS: Partial<Record<CycleStatus, CycleStatus>> = {
  draft: "scheduled",
  scheduled: "open",
  open: "closed",
  closed: "reviewing",
  reviewing: "decisions_released",
  decisions_released: "archived",
};

/** Return true only for the next explicit lifecycle transition. */
export function isLegalCycleTransition(from: CycleStatus, to: CycleStatus): boolean {
  return NEXT_STATUS[from] === to;
}
