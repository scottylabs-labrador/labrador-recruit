import type { AppAbility } from "@recruit/access-control";
import {
  auditEvent,
  recruitmentCycle,
  recruitmentOpening,
  rubric,
  rubricCriterion,
} from "@recruit/db/schema";
import { and, desc, eq, ne } from "drizzle-orm";

import { assertCan } from "../lib/authorize.ts";
import { assertCycleWritable } from "../lib/cycleWrites.ts";
import { db } from "../lib/db.ts";
import { cycleNow } from "../lib/sandbox.ts";
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
} from "../middlewares/errorHandler.ts";

export interface TeamCriterion {
  name: string;
  description: string;
  weight: number;
}
export interface TeamRubric {
  locked?: boolean;
  version: number;
  criteria: TeamCriterion[];
}
function rubricLocked(cycle: { status: string; opensAt: Date | null; clockOffsetSeconds: number }) {
  return (
    cycle.status !== "draft" &&
    (cycle.status !== "scheduled" || !cycle.opensAt || cycle.opensAt <= cycleNow(cycle))
  );
}

export async function readTeamRubric(
  ability: AppAbility,
  cycleId: string,
  teamId: string,
): Promise<TeamRubric> {
  assertCan(ability, "update", "Rubric", { teamId });
  const [opening] = await db
    .select({
      id: recruitmentOpening.id,
      status: recruitmentCycle.status,
      opensAt: recruitmentCycle.opensAt,
      clockOffsetSeconds: recruitmentCycle.clockOffsetSeconds,
    })
    .from(recruitmentOpening)
    .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
    .where(and(eq(recruitmentOpening.teamId, teamId), eq(recruitmentOpening.cycleId, cycleId)));
  if (!opening) throw new NotFoundError();
  const [latest] = await db
    .select({ id: rubric.id, version: rubric.version })
    .from(rubric)
    .where(and(eq(rubric.openingId, opening.id), ne(rubric.status, "draft")))
    .orderBy(desc(rubric.version))
    .limit(1);
  const lock = rubricLocked(opening) ? { locked: true } : {};
  if (!latest) return { ...lock, version: 0, criteria: [] };
  const rows = await db
    .select({
      name: rubricCriterion.name,
      description: rubricCriterion.description,
      weight: rubricCriterion.weight,
    })
    .from(rubricCriterion)
    .where(eq(rubricCriterion.rubricId, latest.id))
    .orderBy(rubricCriterion.position);
  return {
    ...lock,
    version: latest.version,
    criteria: rows.map((row) => ({
      ...row,
      description: row.description ?? "",
      weight: Number(row.weight),
    })),
  };
}

export async function publishTeamRubric(
  ability: AppAbility,
  actorId: string,
  cycleId: string,
  teamId: string,
  input: TeamRubric,
) {
  assertCan(ability, "create", "Rubric", { teamId });
  assertCan(ability, "update", "Rubric", { teamId });
  const criteria = input.criteria.map((c) => ({
    ...c,
    name: c.name.trim(),
    description: c.description.trim(),
  }));
  if (
    !criteria.length ||
    criteria.length > 12 ||
    new Set(criteria.map((c) => c.name.toLowerCase())).size !== criteria.length ||
    criteria.some(
      (c) =>
        !c.name ||
        c.name.length > 100 ||
        c.description.length > 1000 ||
        !Number.isFinite(c.weight) ||
        c.weight < 0.001 ||
        c.weight > 999.999 ||
        Number(c.weight.toFixed(3)) !== c.weight,
    )
  ) {
    throw new ValidationFailedError(
      "Use 1 to 12 distinct criteria, with positive weights up to 999.999 and at most three decimal places.",
    );
  }
  return db.transaction(async (tx) => {
    // Serialize with first-time reviewer assignment on this opening.
    const [opening] = await tx
      .select({
        id: recruitmentOpening.id,
        status: recruitmentCycle.status,
        opensAt: recruitmentCycle.opensAt,
        clockOffsetSeconds: recruitmentCycle.clockOffsetSeconds,
      })
      .from(recruitmentOpening)
      .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
      .where(and(eq(recruitmentOpening.teamId, teamId), eq(recruitmentOpening.cycleId, cycleId)))
      .for("update");
    if (!opening) throw new NotFoundError();
    assertCycleWritable(opening);
    const now = new Date();
    if (rubricLocked(opening))
      throw new ConflictError("Rubrics are locked once applications open.");
    const versions = await tx
      .select({ version: rubric.version, status: rubric.status })
      .from(rubric)
      .where(eq(rubric.openingId, opening.id))
      .orderBy(desc(rubric.version));
    if ((versions.find((v) => v.status !== "draft")?.version ?? 0) !== input.version)
      throw new ConflictError("Someone else published a new rubric. Reload before editing.");
    const version = (versions[0]?.version ?? 0) + 1;
    await tx
      .update(rubric)
      .set({ status: "locked", updatedAt: now })
      .where(and(eq(rubric.openingId, opening.id), eq(rubric.status, "active")));
    const [created] = await tx
      .insert(rubric)
      .values({
        openingId: opening.id,
        teamId,
        version,
        status: "active",
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: rubric.id });
    if (!created) throw new ConflictError("Could not publish rubric.");
    await tx.insert(rubricCriterion).values(
      criteria.map((c, i) => ({
        ...c,
        weight: String(c.weight),
        rubricId: created.id,
        position: i + 1,
        minimumScore: 1,
        maximumScore: 5,
      })),
    );
    await tx.insert(auditEvent).values({
      actorUserId: actorId,
      cycleId,
      teamId,
      action: "rubric.created",
      subjectType: "rubric",
      subjectId: created.id,
      metadataJson: { version, criteria: criteria.length },
      createdAt: now,
    });
    return { version, criteria };
  });
}
