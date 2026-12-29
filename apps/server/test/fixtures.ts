import { account, leadership, permissionGrant, recruitDirector, user } from "@recruit/db/schema";
import jwt from "jsonwebtoken";

import { testDb } from "./harness.ts";
import { privateKeyPem } from "./keys.ts";

/**
 * A bearer token for an authenticated caller.
 *
 * Signed with the suite's own key, which `setup.ts` serves in place of the
 * identity provider's JWKS endpoint. The signature is real and really verified;
 * only the key delivery is local.
 *
 * `groups` decides the global role, exactly as it does in production. An empty
 * list is the common case: somebody who signed in with a CMU account and holds
 * no authority at all.
 */
export function authHeader(opts: { sub: string; groups?: string[] }) {
  const token = jwt.sign({ sub: opts.sub, groups: opts.groups ?? [] }, privateKeyPem, {
    algorithm: "RS256",
    issuer: process.env["AUTH_ISSUER"],
    audience: process.env["AUTH_CLIENT_ID"],
    keyid: "test-kid",
    expiresIn: "1h",
  });
  return { Authorization: `Bearer ${token}` };
}

/**
 * A signed-in CMU account holding no authority at all.
 *
 * The `account` row is what links the identity provider's subject to our
 * `user.id`, and `user.id` is the Andrew ID. Without it a perfectly valid token
 * resolves to nobody — which is the shape of a real first sign-in, and worth
 * being able to construct deliberately.
 */
export async function seedApplicant(
  andrewId: string,
): Promise<{ andrewId: string; headers: Record<string, string> }> {
  const now = new Date();
  await testDb.insert(user).values({
    id: andrewId,
    name: andrewId,
    email: `${andrewId}@andrew.cmu.edu`,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  await testDb.insert(account).values({
    id: `${andrewId}-account`,
    accountId: `${andrewId}-sub`,
    providerId: "keycloak",
    userId: andrewId,
    createdAt: now,
    updatedAt: now,
  });
  return { andrewId, headers: authHeader({ sub: `${andrewId}-sub` }) };
}

/**
 * A signed-in staff member holding one live grant.
 *
 * Built on `seedApplicant`, because the identity half is identical: everybody
 * here is a CMU account, and authority is a `permission_grant` row rather than
 * anything about the account. That is the whole shape of this platform's
 * authorization, so the fixture mirrors it instead of inventing a shortcut.
 */
export async function seedStaff(
  andrewId: string,
  opts: {
    role: "org_admin" | "committee_director" | "question_editor" | "reviewer";
    teamId?: string | null;
    cycleId?: string | null;
    grantedBy?: string;
    expiresAt?: Date | null;
    revokedAt?: Date | null;
  },
): Promise<{ andrewId: string; headers: Record<string, string> }> {
  const seeded = await seedApplicant(andrewId);
  const organization = opts.role === "org_admin";

  await testDb.insert(permissionGrant).values({
    userId: andrewId,
    role: opts.role,
    scope: organization ? "organization" : "team",
    // The database refuses the other combinations, so the fixture cannot
    // construct a grant the product could not.
    teamId: organization ? null : (opts.teamId ?? null),
    cycleId: opts.cycleId ?? null,
    grantedBy: opts.grantedBy ?? andrewId,
    expiresAt: opts.expiresAt ?? null,
    revokedAt: opts.revokedAt ?? null,
    createdAt: new Date(),
  });

  return seeded;
}

/** The Director of ScottyLabs: an office somebody is appointed to, not a grant (ADR 0013). */
export async function seedDirector(
  andrewId: string,
): Promise<{ andrewId: string; headers: Record<string, string> }> {
  const seeded = await seedApplicant(andrewId);
  const office = "Director of ScottyLabs";
  await testDb.insert(leadership).values({
    id: `Exec|${andrewId}`,
    section: "Exec",
    position: office,
    name: andrewId,
    andrewId,
  });
  await testDb.insert(recruitDirector).values({ office, andrewId });
  return seeded;
}

/** Somebody holding developer access, which always has an end date. */
export async function seedDeveloper(
  andrewId: string,
  opts: { expiresAt?: Date; createdAt?: Date; revokedAt?: Date } = {},
): Promise<{ andrewId: string; headers: Record<string, string> }> {
  const seeded = await seedApplicant(andrewId);
  await testDb.insert(permissionGrant).values({
    userId: andrewId,
    role: "developer",
    scope: "organization",
    grantedBy: andrewId,
    createdAt: opts.createdAt ?? new Date(),
    expiresAt: opts.expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    revokedAt: opts.revokedAt ?? null,
  });
  return seeded;
}

/**
 * Every adversary in `docs/authorization.md` section 9, against one committee
 * in one cycle — plus the one caller who should succeed.
 *
 * One builder so every suite exercises the same set, rather than each
 * inventing the cases it happened to think of. The ids are fixed and
 * prefixed, so a suite that also seeds its own staff cannot collide with them.
 *
 * - `unauthenticated` carries no headers at all.
 * - `applicant` is a CMU account with no grant: gate 1 and nothing else.
 * - `keycloakAdmin` holds the identity provider's admin group and no grant —
 *   bootstrap authority, which is deliberately not applicant access.
 * - `otherTeam` directs a *different* committee in the same cycle.
 * - `otherCycle` directs the *same* committee, in a different cycle.
 * - `reviewer` reviews for the same committee and holds no assignment.
 * - `revoked` and `expired` held the right grant, and no longer do.
 * - `director` holds the right grant, live. The only one that succeeds.
 */
export async function seedAdversaries(scope: {
  teamId: string;
  otherTeamId: string;
  cycleId: string;
  otherCycleId: string;
}): Promise<Record<Adversary, Record<string, string>>> {
  const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const director = { role: "committee_director" as const, teamId: scope.teamId };

  const keycloakAdmin = await seedApplicant("adv-kcadmin");
  return {
    unauthenticated: {},
    applicant: (await seedApplicant("adv-applicant")).headers,
    keycloakAdmin: authHeader({
      sub: `${keycloakAdmin.andrewId}-sub`,
      groups: [process.env["ADMIN_GROUP"] as string],
    }),
    otherTeam: (
      await seedStaff("adv-otherteam", {
        ...director,
        teamId: scope.otherTeamId,
        cycleId: scope.cycleId,
      })
    ).headers,
    otherCycle: (await seedStaff("adv-othercycle", { ...director, cycleId: scope.otherCycleId }))
      .headers,
    reviewer: (
      await seedStaff("adv-reviewer", {
        role: "reviewer",
        teamId: scope.teamId,
        cycleId: scope.cycleId,
      })
    ).headers,
    revoked: (
      await seedStaff("adv-revoked", { ...director, cycleId: scope.cycleId, revokedAt: past })
    ).headers,
    expired: (
      await seedStaff("adv-expired", { ...director, cycleId: scope.cycleId, expiresAt: past })
    ).headers,
    director: (await seedStaff("adv-director", { ...director, cycleId: scope.cycleId })).headers,
  };
}

export type Adversary =
  | "unauthenticated"
  | "applicant"
  | "keycloakAdmin"
  | "otherTeam"
  | "otherCycle"
  | "reviewer"
  | "revoked"
  | "expired"
  | "director";
