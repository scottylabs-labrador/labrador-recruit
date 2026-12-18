import { describe, expect, it } from "vitest";

import { CYCLE_STATUSES, isLegalCycleTransition } from "../src/cycles/status.ts";

describe("cycle status transitions", () => {
  it("allows only the next transition in the documented lifecycle", () => {
    for (let index = 0; index < CYCLE_STATUSES.length - 1; index += 1) {
      expect(isLegalCycleTransition(CYCLE_STATUSES[index]!, CYCLE_STATUSES[index + 1]!)).toBe(true);
    }
  });

  it("refuses skipped, backwards, and terminal transitions", () => {
    expect(isLegalCycleTransition("draft", "open")).toBe(false);
    expect(isLegalCycleTransition("closed", "scheduled")).toBe(false);
    expect(isLegalCycleTransition("archived", "archived")).toBe(false);
  });
});
