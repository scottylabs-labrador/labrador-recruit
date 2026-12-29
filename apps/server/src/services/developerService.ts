import type { AppAbility } from "@recruit/access-control";
import { auditEvent, permissionGrant, user } from "@recruit/db/schema";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { assertCan } from "../lib/authorize.ts";
import { db, type Transaction } from "../lib/db.ts";
import { NotFoundError, ValidationFailedError } from "../middlewares/errorHandler.ts";

/**
 * Developer access: configuration everywhere, applicant data nowhere, and it
 * always ends (ADR 0013).
 *
 * Separate from `invitationService` because a developer grant belongs to no
 * cycle, so nothing that finds a grant through its cycle can reach it.
 */

/** The database refuses more than this too. */
const MAX_DAYS = 183;

export interface DeveloperRow {
  grantId: string;
  andrewId: string;
  name: string;
  expiresAt: string;
  grantedBy: string;
}

const live = (now: Date) =>
  and(
    eq(permissionGrant.role, "developer"),
    isNull(permissionGrant.revokedAt),
    gt(permissionGrant.expiresAt, now),
  );

async function close(
  tx: Transaction,
  row: { id: string; userId: string; expiresAt: Date | null },
  actorId: string,
  now: Date,
) {
  await tx.update(permissionGrant).set({ revokedAt: now }).where(eq(permissionGrant.id, row.id));
  await tx.insert(auditEvent).values({
    actorUserId: actorId,
    action: "grant.revoked",
    subjectType: "permission_grant",
    subjectId: row.id,
    metadataJson: {
      role: "developer",
      userId: row.userId,
      expiresAt: row.expiresAt?.toISOString() ?? null,
    },
    createdAt: now,
  });
}

export const developerService = {
  async list(ability: AppAbility): Promise<DeveloperRow[]> {
    assertCan(ability, "read", "PermissionGrant", {});
    const granter = alias(user, "granter");
    const rows = await db
      .select({
        grantId: permissionGrant.id,
        andrewId: user.id,
        name: user.name,
        expiresAt: permissionGrant.expiresAt,
        grantedBy: granter.name,
      })
      .from(permissionGrant)
      .innerJoin(user, eq(user.id, permissionGrant.userId))
      .innerJoin(granter, eq(granter.id, permissionGrant.grantedBy))
      .where(live(new Date()))
      .orderBy(asc(user.name));
    // The database requires an end date for this role; the column type does not know that.
    return rows.map((row) => ({ ...row, expiresAt: row.expiresAt!.toISOString() }));
  },

  /** Issues a grant. Somebody who already has one gets a new end date, recorded as a new grant. */
  async issue(ability: AppAbility, actorId: string, id: string, ends: string) {
    assertCan(ability, "grant", "PermissionGrant", { teamId: null, role: "developer" });
    const andrewId = id.trim().toLowerCase();
    if (!/^[a-z][a-z0-9]{0,31}$/.test(andrewId))
      throw new ValidationFailedError("Use an Andrew ID without the email domain.");
    const now = new Date();
    const expiresAt = new Date(ends);
    const latest = new Date(now.getTime() + MAX_DAYS * 24 * 60 * 60 * 1000);
    if (!(expiresAt > now && expiresAt <= latest))
      throw new ValidationFailedError(
        "Choose an end date in the future, no more than six months from today.",
      );
    return await db.transaction(async (tx) => {
      const [person] = await tx.select({ id: user.id }).from(user).where(eq(user.id, andrewId));
      if (!person)
        throw new ValidationFailedError(
          `${andrewId} hasn’t signed in to Recruit yet. Ask them to sign in once, then add them.`,
        );
      const held = await tx
        .select()
        .from(permissionGrant)
        .where(
          and(
            eq(permissionGrant.userId, andrewId),
            eq(permissionGrant.role, "developer"),
            isNull(permissionGrant.revokedAt),
          ),
        )
        .for("update");
      for (const row of held) await close(tx, row, actorId, now);
      const [created] = await tx
        .insert(permissionGrant)
        .values({
          userId: andrewId,
          role: "developer",
          scope: "organization",
          grantedBy: actorId,
          expiresAt,
          createdAt: now,
        })
        .returning({ id: permissionGrant.id });
      await tx.insert(auditEvent).values({
        actorUserId: actorId,
        action: "grant.created",
        subjectType: "permission_grant",
        subjectId: created!.id,
        metadataJson: { role: "developer", userId: andrewId, expiresAt: expiresAt.toISOString() },
        createdAt: now,
      });
      return { grantId: created!.id, role: "developer" };
    });
  },

  async revoke(ability: AppAbility, actorId: string, grantId: string): Promise<void> {
    assertCan(ability, "grant", "PermissionGrant", { teamId: null, role: "developer" });
    const now = new Date();
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(permissionGrant)
        .where(and(eq(permissionGrant.id, grantId), live(now)))
        .for("update");
      if (!row) throw new NotFoundError();
      await close(tx, row, actorId, now);
    });
  },

  /** Somebody handing back their own access, which needs no authority but theirs. */
  async giveUp(userId: string): Promise<void> {
    const now = new Date();
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(permissionGrant)
        .where(and(eq(permissionGrant.userId, userId), live(now)))
        .for("update");
      if (!row) throw new NotFoundError();
      await close(tx, row, userId, now);
    });
  },
};
