import type { AppAbility } from "@recruit/access-control";
import {
  application,
  auditEvent,
  candidateProfile,
  form,
  formResponse,
  invitation,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
} from "@recruit/db/schema";
import { and, count, countDistinct, eq, isNotNull, or } from "drizzle-orm";

import { assertCan } from "../lib/authorize.ts";
import { db } from "../lib/db.ts";
import { ConflictError, NotFoundError } from "../middlewares/errorHandler.ts";

export interface CycleDeletionSummary {
  name: string;
  /** False once anybody has started an application, submitted or not. */
  deletable: boolean;
  /** Students with an application or a saved answer. */
  applicants: number;
  /** Students who opened the applicant pages and went no further. */
  visitors: number;
  committees: number;
  forms: number;
  staffGrants: number;
  invitations: number;
}

type Reader = Pick<typeof db, "select">;

async function summarize(tx: Reader, cycleId: string, name: string): Promise<CycleDeletionSummary> {
  const one = async (query: PromiseLike<{ n: number }[]>) => (await query)[0]?.n ?? 0;
  const applicants = await one(
    tx
      .select({ n: countDistinct(candidateProfile.id) })
      .from(candidateProfile)
      .leftJoin(application, eq(application.candidateProfileId, candidateProfile.id))
      .leftJoin(formResponse, eq(formResponse.candidateProfileId, candidateProfile.id))
      .where(
        and(
          eq(candidateProfile.cycleId, cycleId),
          or(isNotNull(application.id), isNotNull(formResponse.id)),
        ),
      ),
  );
  const profiles = await one(
    tx.select({ n: count() }).from(candidateProfile).where(eq(candidateProfile.cycleId, cycleId)),
  );
  return {
    name,
    deletable: applicants === 0,
    applicants,
    visitors: profiles - applicants,
    committees: await one(
      tx
        .select({ n: count() })
        .from(recruitmentOpening)
        .where(eq(recruitmentOpening.cycleId, cycleId)),
    ),
    forms: await one(tx.select({ n: count() }).from(form).where(eq(form.cycleId, cycleId))),
    staffGrants: await one(
      tx.select({ n: count() }).from(permissionGrant).where(eq(permissionGrant.cycleId, cycleId)),
    ),
    invitations: await one(
      tx.select({ n: count() }).from(invitation).where(eq(invitation.cycleId, cycleId)),
    ),
  };
}

/** Deleting a cycle nobody has applied to. See ADR 0015. */
export const cycleDeletionService = {
  async preview(ability: AppAbility, cycleId: string): Promise<CycleDeletionSummary> {
    const [cycle] = await db
      .select({ name: recruitmentCycle.name, isSandbox: recruitmentCycle.isSandbox })
      .from(recruitmentCycle)
      .where(eq(recruitmentCycle.id, cycleId));
    if (!cycle) throw new NotFoundError();
    assertCan(ability, "delete", "RecruitmentCycle", { id: cycleId, isSandbox: cycle.isSandbox });
    return await summarize(db, cycleId, cycle.name);
  },

  async remove(ability: AppAbility, actorUserId: string, cycleId: string): Promise<void> {
    await db.transaction(async (tx) => {
      const [cycle] = await tx
        .select({
          name: recruitmentCycle.name,
          status: recruitmentCycle.status,
          isSandbox: recruitmentCycle.isSandbox,
        })
        .from(recruitmentCycle)
        .where(eq(recruitmentCycle.id, cycleId))
        .for("update");
      if (!cycle) throw new NotFoundError();
      assertCan(ability, "delete", "RecruitmentCycle", {
        id: cycleId,
        isSandbox: cycle.isSandbox,
      });

      /*
       * Both locks, before counting. A new profile needs a key-share lock on
       * the cycle, and a new application or answer needs one on the profile.
       * Without these, an application committed between the count and the
       * delete would be cascaded away.
       */
      await tx
        .select({ id: candidateProfile.id })
        .from(candidateProfile)
        .where(eq(candidateProfile.cycleId, cycleId))
        .for("update");

      const { deletable, name, ...counts } = await summarize(tx, cycleId, cycle.name);
      if (!deletable)
        throw new ConflictError(
          `Students have started applications in ${name}, so it can't be deleted. Archive it after results are out instead.`,
        );

      await tx.delete(recruitmentCycle).where(eq(recruitmentCycle.id, cycleId));
      await tx.insert(auditEvent).values({
        actorUserId,
        cycleId,
        teamId: null,
        action: "cycle.deleted",
        subjectType: "RecruitmentCycle",
        subjectId: cycleId,
        metadataJson: { name, status: cycle.status, ...counts },
        createdAt: new Date(),
      });
    });
  },
};
