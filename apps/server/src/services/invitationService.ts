import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { AppAbility, GrantRole, ScopedUser } from "@recruit/access-control";
import { defineAbilityFor, forSubject } from "@recruit/access-control";
import {
  auditEvent,
  invitation,
  invitationRole,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
  team,
  user,
} from "@recruit/db/schema";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";

import { assertCan } from "../lib/authorize.ts";
import { assertCycleWritable } from "../lib/cycleWrites.ts";
import { db } from "../lib/db.ts";
import type { Transaction } from "../lib/db.ts";
import { leadershipAccess } from "../lib/leadershipAccess.ts";
import { assertSandboxRecipients } from "../lib/sandbox.ts";
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
} from "../middlewares/errorHandler.ts";

const DEFAULT_INVITATION_LIFETIME_HOURS = 72;
/** The longest a grant given for an emergency may last. ADR 0013. */
const MAX_TEMPORARY_HOURS = 72;
/** The roles a committee can hand out. A developer grant has its own route. */
const GRANT_ROLES: readonly GrantRole[] = [
  "org_admin",
  "committee_director",
  "question_editor",
  "reviewer",
];

interface IssueInvitationInput {
  email: string;
  teamId: string;
  cycleId: string;
  roles: readonly string[];
  expiresInHours?: number;
}

interface GrantInput {
  userId: string;
  role: string;
  teamId: string;
  cycleId: string;
  expiresInHours?: number;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function assertRoles(roles: readonly string[]): asserts roles is readonly GrantRole[] {
  if (roles.length === 0 || roles.some((role) => !GRANT_ROLES.includes(role as GrantRole))) {
    throw new ValidationFailedError("Choose at least one valid permission role.");
  }
}

async function grantAbility(
  tx: Transaction,
  userId: string,
  globalRole: "admin" | "user",
  cycleId: string | null,
) {
  const now = new Date();
  const grantRows = await tx
    .select({
      role: permissionGrant.role,
      scope: permissionGrant.scope,
      teamId: permissionGrant.teamId,
      cycleId: permissionGrant.cycleId,
    })
    .from(permissionGrant)
    .where(
      and(
        eq(permissionGrant.userId, userId),
        isNull(permissionGrant.revokedAt),
        or(isNull(permissionGrant.expiresAt), gt(permissionGrant.expiresAt, now)),
        cycleId === null
          ? isNull(permissionGrant.cycleId)
          : or(isNull(permissionGrant.cycleId), eq(permissionGrant.cycleId, cycleId)),
      ),
    );
  // The Director of ScottyLabs invites by holding the office, which is not a row.
  const { director } = await leadershipAccess(userId, tx);
  const scoped: ScopedUser = {
    id: userId,
    role: globalRole,
    cycleId,
    grants: director
      ? [...grantRows, { role: "org_admin", scope: "organization", teamId: null, cycleId: null }]
      : grantRows,
    assignedApplicationIds: [],
    unblindedApplicationIds: [],
    visibleCandidateProfileIds: [],
  };
  return defineAbilityFor(scoped);
}

export const invitationService = {
  async lookupDirector(
    ability: AppAbility,
    input: { cycleId: string; teamId: string; query: string },
  ) {
    assertCan(ability, "grant", "PermissionGrant", {
      teamId: input.teamId,
      role: "committee_director",
    });
    const term = input.query.trim().toLowerCase();
    if (!term || term.length > 100)
      throw new ValidationFailedError("Enter an Andrew ID or full name.");
    const [opening] = await db
      .select({ id: recruitmentOpening.id })
      .from(recruitmentOpening)
      .where(
        and(
          eq(recruitmentOpening.cycleId, input.cycleId),
          eq(recruitmentOpening.teamId, input.teamId),
        ),
      )
      .limit(1);
    if (!opening) throw new NotFoundError();
    // Exact matches only. Never offer a browsable directory of applicants.
    return db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(or(eq(user.id, term), eq(sql<string>`lower(${user.name})`, term)))
      .orderBy(user.id)
      .limit(10);
  },
  async listDirectors(ability: AppAbility, cycleId: string) {
    assertCan(ability, "read", "PermissionGrant", {});
    const rows = await db
      .select({ id: user.id, name: user.name, teamId: permissionGrant.teamId })
      .from(permissionGrant)
      .innerJoin(user, eq(user.id, permissionGrant.userId))
      .where(
        and(
          eq(permissionGrant.cycleId, cycleId),
          eq(permissionGrant.role, "committee_director"),
          isNull(permissionGrant.revokedAt),
          or(isNull(permissionGrant.expiresAt), gt(permissionGrant.expiresAt, new Date())),
        ),
      )
      .orderBy(user.name);
    return rows.flatMap((row) => (row.teamId === null ? [] : [{ ...row, teamId: row.teamId }]));
  },

  bootstrapOrgAdmin: async (
    ability: AppAbility,
    actorId: string,
    userId: string,
  ): Promise<{ grantId: string; role: "org_admin" }> => {
    if (userId !== actorId) throw new NotFoundError();
    assertCan(ability, "grant", "PermissionGrant", { teamId: null, role: "org_admin" });
    const now = new Date();
    const id = randomUUID();
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(8462016)`);
      const [existing] = await tx
        .select({ id: permissionGrant.id })
        .from(permissionGrant)
        .where(
          and(
            eq(permissionGrant.role, "org_admin"),
            eq(permissionGrant.scope, "organization"),
            isNull(permissionGrant.revokedAt),
            or(isNull(permissionGrant.expiresAt), gt(permissionGrant.expiresAt, now)),
          ),
        )
        .limit(1);
      if (existing)
        throw new ConflictError("Organization administration has already been bootstrapped.");
      await tx.insert(permissionGrant).values({
        id,
        userId,
        role: "org_admin",
        scope: "organization",
        teamId: null,
        cycleId: null,
        grantedBy: actorId,
        createdAt: now,
      });
      await tx.insert(auditEvent).values({
        actorUserId: actorId,
        cycleId: null,
        teamId: null,
        action: "grant.bootstrap_created",
        subjectType: "permission_grant",
        subjectId: id,
        metadataJson: { userId, role: "org_admin" },
        createdAt: now,
      });
    });
    return { grantId: id, role: "org_admin" as const };
  },

  issue: async (
    ability: AppAbility,
    input: IssueInvitationInput,
    inviterId: string,
  ): Promise<{ invitationId: string; token: string; expiresAt: string }> => {
    const roles: readonly string[] = input.roles;
    assertRoles(roles);
    const email = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@(?:andrew\.cmu\.edu|cmu\.edu)$/i.test(email))
      throw new ValidationFailedError("Enter a CMU email address.");
    for (const role of roles)
      assertCan(ability, "create", "Invitation", { teamId: input.teamId, role });
    const token = randomBytes(32).toString("base64url");
    const id = randomUUID();
    const now = new Date();
    const expiryHours = input.expiresInHours ?? DEFAULT_INVITATION_LIFETIME_HOURS;
    if (!Number.isInteger(expiryHours) || expiryHours < 1 || expiryHours > 168)
      throw new ValidationFailedError("Invitation expiry must be between 1 and 168 hours.");
    const expiresAt = new Date(now.getTime() + expiryHours * 60 * 60 * 1000);
    await db.transaction(async (tx) => {
      const [teamRow] = await tx
        .select({ id: team.id })
        .from(team)
        .where(eq(team.id, input.teamId));
      if (!teamRow) throw new NotFoundError();
      {
        const [cycleRow] = await tx
          .select({
            id: recruitmentCycle.id,
            status: recruitmentCycle.status,
            isSandbox: recruitmentCycle.isSandbox,
          })
          .from(recruitmentCycle)
          .where(eq(recruitmentCycle.id, input.cycleId));
        if (!cycleRow) throw new NotFoundError();
        assertCycleWritable(cycleRow);
        if (cycleRow.isSandbox)
          throw new ConflictError("Invitations aren’t sent from the test cycle.");
      }
      await tx.insert(invitation).values({
        id,
        email,
        invitedBy: inviterId,
        teamId: input.teamId,
        cycleId: input.cycleId,
        tokenHash: hashToken(token),
        expiresAt,
        createdAt: now,
      });
      await tx.insert(invitationRole).values(roles.map((role) => ({ invitationId: id, role })));
      await tx.insert(auditEvent).values({
        actorUserId: inviterId,
        cycleId: input.cycleId,
        teamId: input.teamId,
        action: "invitation.issued",
        subjectType: "invitation",
        subjectId: id,
        metadataJson: { email, roles },
        createdAt: now,
      });
    });
    return { invitationId: id, token, expiresAt: expiresAt.toISOString() };
  },

  grant: async (
    ability: AppAbility,
    input: GrantInput,
    actorId: string,
  ): Promise<{ grantId: string; role: string }> => {
    assertRoles([input.role]);
    if (input.role === "org_admin") throw new NotFoundError();
    assertCan(ability, "grant", "PermissionGrant", {
      teamId: input.teamId,
      role: input.role as GrantRole,
    });
    const hours = input.expiresInHours;
    if (
      hours !== undefined &&
      (!Number.isInteger(hours) || hours < 1 || hours > MAX_TEMPORARY_HOURS)
    )
      throw new ValidationFailedError("Temporary access lasts from 1 to 72 hours.");
    const now = new Date();
    const expiresAt = hours === undefined ? null : new Date(now.getTime() + hours * 60 * 60 * 1000);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      const [recipient] = await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, input.userId));
      const [teamRow] = await tx
        .select({ id: team.id })
        .from(team)
        .where(eq(team.id, input.teamId));
      if (!recipient || !teamRow) throw new NotFoundError();
      {
        const [cycleRow] = await tx
          .select({
            id: recruitmentCycle.id,
            status: recruitmentCycle.status,
            isSandbox: recruitmentCycle.isSandbox,
          })
          .from(recruitmentCycle)
          .where(eq(recruitmentCycle.id, input.cycleId));
        if (!cycleRow) throw new NotFoundError();
        assertCycleWritable(cycleRow);
        await assertSandboxRecipients(tx, cycleRow, [input.userId], now);
      }
      const same = await tx
        .select({ id: permissionGrant.id, expiresAt: permissionGrant.expiresAt })
        .from(permissionGrant)
        .where(
          and(
            eq(permissionGrant.userId, input.userId),
            eq(permissionGrant.role, input.role as GrantRole),
            eq(permissionGrant.teamId, input.teamId),
            eq(permissionGrant.cycleId, input.cycleId),
            isNull(permissionGrant.revokedAt),
          ),
        )
        .for("update");
      for (const row of same) {
        if (row.expiresAt === null || row.expiresAt > now)
          throw new ConflictError(`${input.userId} already has this access.`);
        // One that ran out still holds the unique slot, so close it before reissuing.
        await tx
          .update(permissionGrant)
          .set({ revokedAt: now })
          .where(eq(permissionGrant.id, row.id));
      }
      await tx.insert(permissionGrant).values({
        id,
        userId: input.userId,
        role: input.role as GrantRole,
        scope: "team",
        teamId: input.teamId,
        cycleId: input.cycleId,
        grantedBy: actorId,
        expiresAt,
        createdAt: now,
      });
      await tx.insert(auditEvent).values({
        actorUserId: actorId,
        cycleId: input.cycleId,
        teamId: input.teamId,
        action: "grant.created",
        subjectType: "permission_grant",
        subjectId: id,
        metadataJson: {
          userId: input.userId,
          role: input.role,
          ...(expiresAt === null ? {} : { expiresAt: expiresAt.toISOString() }),
        },
        createdAt: now,
      });
    });
    return { grantId: id, role: input.role };
  },

  preview: async (
    token: string,
  ): Promise<{
    email: string;
    teamName: string | null;
    inviterName: string;
    roles: string[];
    expiresAt: string;
  }> => {
    const [row] = await db
      .select({
        id: invitation.id,
        email: invitation.email,
        teamName: team.name,
        expiresAt: invitation.expiresAt,
        acceptedAt: invitation.acceptedAt,
        revokedAt: invitation.revokedAt,
        inviterName: user.name,
      })
      .from(invitation)
      .leftJoin(team, eq(invitation.teamId, team.id))
      .innerJoin(user, eq(invitation.invitedBy, user.id))
      .where(eq(invitation.tokenHash, hashToken(token)));
    if (!row || row.acceptedAt !== null || row.revokedAt !== null || row.expiresAt <= new Date())
      throw new NotFoundError();
    const roles = await db
      .select({ role: invitationRole.role })
      .from(invitationRole)
      .where(eq(invitationRole.invitationId, row.id));
    return {
      email: row.email,
      teamName: row.teamName,
      inviterName: row.inviterName,
      roles: roles.map((item) => item.role),
      expiresAt: row.expiresAt.toISOString(),
    };
  },

  accept: async (
    token: string,
    acceptingUserId: string,
  ): Promise<{ accepted: true; roles: string[] }> => {
    const now = new Date();
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(invitation)
        .where(
          and(
            eq(invitation.tokenHash, hashToken(token)),
            isNull(invitation.acceptedAt),
            isNull(invitation.revokedAt),
            gt(invitation.expiresAt, now),
          ),
        )
        .for("update");
      if (!row) throw new NotFoundError();
      if (!row.cycleId || !row.teamId) throw new NotFoundError();
      {
        const [cycle] = await tx
          .select({ id: recruitmentCycle.id, status: recruitmentCycle.status })
          .from(recruitmentCycle)
          .where(eq(recruitmentCycle.id, row.cycleId));
        if (!cycle) throw new NotFoundError();
        assertCycleWritable(cycle);
      }
      const [recipient] = await tx
        .select({ email: user.email, emailVerified: user.emailVerified })
        .from(user)
        .where(eq(user.id, acceptingUserId));
      if (
        !recipient ||
        !recipient.emailVerified ||
        recipient.email.toLowerCase() !== row.email.toLowerCase()
      )
        throw new NotFoundError();
      const roles = await tx
        .select({ role: invitationRole.role })
        .from(invitationRole)
        .where(eq(invitationRole.invitationId, row.id));
      const inviterAbility = await grantAbility(tx, row.invitedBy, "user", row.cycleId);
      for (const item of roles)
        assertCan(inviterAbility, "create", "Invitation", { teamId: row.teamId, role: item.role });
      const claimed = await tx
        .update(invitation)
        .set({ acceptedAt: now })
        .where(
          and(
            eq(invitation.id, row.id),
            isNull(invitation.acceptedAt),
            isNull(invitation.revokedAt),
            gt(invitation.expiresAt, now),
          ),
        )
        .returning({ id: invitation.id });
      if (claimed.length !== 1) throw new ConflictError("This invitation has already been used.");
      for (const item of roles) {
        const [grant] = await tx
          .insert(permissionGrant)
          .values({
            userId: acceptingUserId,
            role: item.role,
            scope: "team",
            teamId: row.teamId,
            cycleId: row.cycleId,
            grantedBy: row.invitedBy,
            createdAt: now,
          })
          .returning({ id: permissionGrant.id });
        await tx.insert(auditEvent).values({
          actorUserId: acceptingUserId,
          cycleId: row.cycleId,
          teamId: row.teamId,
          action: "grant.created",
          subjectType: "permission_grant",
          subjectId: grant!.id,
          metadataJson: { role: item.role, grantedBy: row.invitedBy },
          createdAt: now,
        });
      }
      await tx.insert(auditEvent).values({
        actorUserId: acceptingUserId,
        cycleId: row.cycleId,
        teamId: row.teamId,
        action: "invitation.accepted",
        subjectType: "invitation",
        subjectId: row.id,
        metadataJson: { roles: roles.map((item) => item.role) },
        createdAt: now,
      });
      return { accepted: true, roles: roles.map((item) => item.role) };
    });
  },

  revokeInvitation: async (
    ability: AppAbility,
    cycleId: string,
    invitationId: string,
    actorId: string,
  ) => {
    const now = new Date();
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(invitation)
        .where(
          and(
            eq(invitation.id, invitationId),
            eq(invitation.cycleId, cycleId),
            isNull(invitation.acceptedAt),
            isNull(invitation.revokedAt),
          ),
        )
        .for("update");
      if (!row) throw new NotFoundError();
      const roles = await tx
        .select({ role: invitationRole.role })
        .from(invitationRole)
        .where(eq(invitationRole.invitationId, invitationId));
      assertCan(ability, "delete", "Invitation", { teamId: row.teamId });
      // Roles live on invitation_role. Only organization administrators have
      // unrestricted invitation management. Directors can revoke helpers only.
      if (!ability.can("read", forSubject("Invitation", { teamId: row.teamId }) as never)) {
        for (const item of roles) {
          assertCan(ability, "create", "Invitation", { teamId: row.teamId, role: item.role });
        }
      }
      await tx.update(invitation).set({ revokedAt: now }).where(eq(invitation.id, invitationId));
      await tx.insert(auditEvent).values({
        actorUserId: actorId,
        cycleId,
        teamId: row.teamId,
        action: "invitation.revoked",
        subjectType: "invitation",
        subjectId: invitationId,
        metadataJson: { roles: roles.map((item) => item.role) },
        createdAt: now,
      });
    });
  },

  revokeGrant: async (ability: AppAbility, cycleId: string, grantId: string, actorId: string) => {
    const now = new Date();
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(permissionGrant)
        .where(
          and(
            eq(permissionGrant.id, grantId),
            eq(permissionGrant.cycleId, cycleId),
            isNull(permissionGrant.revokedAt),
          ),
        )
        .for("update");
      if (!row) throw new NotFoundError();
      assertCan(ability, "grant", "PermissionGrant", { teamId: row.teamId, role: row.role });
      await tx
        .update(permissionGrant)
        .set({ revokedAt: now })
        .where(eq(permissionGrant.id, grantId));
      await tx.insert(auditEvent).values({
        actorUserId: actorId,
        cycleId: row.cycleId,
        teamId: row.teamId,
        action: "grant.revoked",
        subjectType: "permission_grant",
        subjectId: grantId,
        metadataJson: { role: row.role, userId: row.userId },
        createdAt: now,
      });
    });
  },
};
