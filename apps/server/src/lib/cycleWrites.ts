import type { RecruitmentCycle } from "@recruit/db/schema";

import { ValidationFailedError } from "../middlewares/errorHandler.ts";

/** Shared guard for every mutation scoped to a cycle. */
export function assertCycleWritable(cycle: Pick<RecruitmentCycle, "status">): void {
  if (cycle.status === "archived") {
    throw new ValidationFailedError("Archived cycles are read-only.");
  }
}
