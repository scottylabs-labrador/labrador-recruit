import type { Grant, ScopedUser, User } from "@recruit/access-control";
import { defineAbilityFor, drizzleWhere, NotPermittedError } from "@recruit/access-control";
import {
  application,
  candidateProfile,
  permissionGrant,
  review,
  reviewAssignment,
} from "@recruit/db/schema";
import { and, eq, gt, inArray, isNull, ne, or, type SQL } from "drizzle-orm";

import { db } from "./db.ts";
import { boardOpenings, leadershipAccess, officeIsVacant } from "./leadershipAccess.ts";
import { sandboxStanding, sandboxTeamIds, type SandboxStanding } from "./sandbox.ts";

/** The grants a caller acts with, before anything is looked up through them. */
type Standing = Pick<
  ScopedUser,
  "role" | "grants" | "directorOffice" | "isDeveloper" | "runsSandbox"
> & {
  /** Teams this caller reviews for as a Senior Advisory Board member. */
  boardIds: readonly string[];
};

/**
 * Standing in the test cycle, which replaces everything the caller holds
 * elsewhere (ADR 0014).
 *
 * Nobody without developer access has any, whatever their grants or office say.
 * The global role is dropped too, so the Keycloak admin group is nobody here.
 * Every grant made here names a test team, and no real row carries one.
 */
async function standingInSandbox(
  sandbox: SandboxStanding,
  cycleId: string,
  user: User,
): Promise<Standing> {
  const nobody: Standing = { role: "user", grants: [], boardIds: [] };
  if (!sandbox.isDeveloper || user.role === "guest") return nobody;
  const { view } = sandbox;
  if (view) {
    const viewed = { ...nobody, isDeveloper: true };
    if (view.role === "applicant" || view.teamId === null) return viewed;
    return {
      ...viewed,
      grants: [{ role: view.role, scope: "team", teamId: view.teamId, cycleId }],
    };
  }
  const teamIds = await sandboxTeamIds();
  return {
    ...nobody,
    isDeveloper: true,
    runsSandbox: true,
    grants: teamIds.map((teamId) => ({
      role: "committee_director",
      scope: "team",
      teamId,
      cycleId,
    })),
  };
}

/**
 * The caller's live grants and the sets no rule can express.
 *
 * Queries run per request and **never cached**. That is a stated
 * requirement rather than an optimisation nobody got round to: revocation has
 * to take effect on the next request, so there is no cached permission state
 * and no role list embedded in a session. Do not add a cache here without an
 * ADR — `docs/authorization.md` section 5 says so, and the immediate-effect
 * property is the reason a director can remove somebody's access and have it
 * mean something.
 */
export async function resolveScopedUser(user: User, cycleId: string | null): Promise<ScopedUser> {
  /*
   * A guest is resolved without touching the database.
   *
   * `getAcUserFromRequest` returns `{ id: "", role: "guest" }` for a valid
   * token belonging to somebody we have never seen — a first sign-in before
   * the callback has written the account row, or a token from another realm.
   * Looking up grants for an empty id would be meaningless at best, and at
   * worst a future row with an empty `user_id` would hand it authority.
   */
  if (user.role === "guest" || user.id === "") {
    return {
      ...user,
      cycleId,
      grants: [],
      assignedApplicationIds: [],
      unblindedApplicationIds: [],
      visibleCandidateProfileIds: [],
    };
  }

  const now = new Date();
  const sandbox = await sandboxStanding(user.id, now);
  let standing: Standing;
  if (cycleId !== null && cycleId === sandbox.cycleId) {
    standing = await standingInSandbox(sandbox, cycleId, user);
  } else if (sandbox.view) {
    // Viewing the test cycle as somebody. Real work waits until they stop.
    standing = { role: "user", grants: [], boardIds: [], isDeveloper: true };
  } else {
    standing = {
      ...(await realStanding(user, cycleId, now)),
      ...(sandbox.isDeveloper ? { isDeveloper: true } : {}),
    };
  }
  return await withApplications({ ...user, ...standing }, cycleId);
}

/** What the caller really holds, for one real cycle or for none. */
async function realStanding(user: User, cycleId: string | null, now: Date): Promise<Standing> {
  /*
   * Live means not revoked and not expired, against the server clock.
   *
   * The clock is the server's deliberately: a client-supplied time would make
   * expiry something the caller controls.
   */
  const live = and(
    eq(permissionGrant.userId, user.id),
    isNull(permissionGrant.revokedAt),
    or(isNull(permissionGrant.expiresAt), gt(permissionGrant.expiresAt, now)),
  );

  /*
   * Applicable to the cycle being acted in.
   *
   * A grant naming a different cycle conveys nothing — last season's director
   * is not this season's. A grant with a null `cycle_id` is deliberately
   * cycle-independent and applies in whichever cycle is being acted in; with
   * no cycle in hand, only those apply, which is the bootstrap and
   * organization-admin case.
   */
  const applicable =
    cycleId === null
      ? isNull(permissionGrant.cycleId)
      : or(isNull(permissionGrant.cycleId), eq(permissionGrant.cycleId, cycleId));

  const grantRows = await db
    .select({
      role: permissionGrant.role,
      scope: permissionGrant.scope,
      teamId: permissionGrant.teamId,
      cycleId: permissionGrant.cycleId,
    })
    .from(permissionGrant)
    .where(and(live, applicable));

  const grants: Grant[] = grantRows.map((row) => ({
    role: row.role,
    scope: row.scope,
    teamId: row.teamId,
    cycleId: row.cycleId,
  }));

  const { director, board } = await leadershipAccess(user.id);
  if (director)
    grants.push({ role: "org_admin", scope: "organization", cycleId: null, teamId: null });
  let directorOffice: ScopedUser["directorOffice"];
  if (director) directorOffice = "holder";
  else if (user.role === "admin" && (await officeIsVacant())) directorOffice = "vacant";
  const boardIds =
    board && cycleId
      ? (await boardOpenings()).filter((o) => o.cycleId === cycleId).map((o) => o.teamId)
      : [];
  for (const teamId of boardIds) grants.push({ role: "reviewer", scope: "team", teamId, cycleId });
  return {
    role: user.role,
    grants,
    boardIds,
    ...(directorOffice === undefined ? {} : { directorOffice }),
  };
}

/** Adds the sets no rule can express: which applications, and so which people. */
async function withApplications(
  user: User & Standing,
  cycleId: string | null,
): Promise<ScopedUser> {
  const { boardIds, ...caller } = user;

  /*
   * The applications assigned to this caller.
   *
   * A team-scoped reviewer grant conveys standing, not content, so this set is
   * the difference between "reviews for Labrador" and "may read these twelve
   * applications". Cancelled and conflicted assignments are excluded: a
   * director who takes work back or a reviewer who declares a conflict also
   * loses access.
   */
  const assignments =
    cycleId === null
      ? []
      : await db
          .select({ applicationId: reviewAssignment.applicationId })
          .from(reviewAssignment)
          .innerJoin(application, eq(application.id, reviewAssignment.applicationId))
          .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
          .where(
            and(
              eq(reviewAssignment.reviewerId, user.id),
              or(
                eq(reviewAssignment.boardOnly, false),
                and(
                  inArray(reviewAssignment.teamId, [...boardIds]),
                  ne(application.status, "withdrawn"),
                  ne(application.status, "draft"),
                  ne(candidateProfile.userId, user.id),
                ),
              ),
              ne(reviewAssignment.status, "cancelled"),
              ne(reviewAssignment.status, "conflicted"),
              eq(candidateProfile.cycleId, cycleId),
            ),
          );

  /*
   * The applications where this caller's **own** review is submitted.
   *
   * The cross-row rule, resolved into an ordinary id set. Two conditions, and
   * both matter:
   *
   * - `reviewerId = caller` — a peer finishing first must not unblind the
   *   application for everybody else. Independent review would mean nothing if
   *   one fast reviewer opened the floodgates.
   * - `status = 'submitted'` — a draft does not unblind. Otherwise opening the
   *   form and typing a single character would reveal every peer's scores,
   *   which is exactly the influence the rule exists to prevent.
   */
  const unblinded =
    cycleId === null
      ? []
      : await db
          /*
           * Read straight off `review`, which carries its application and reviewer
           * as copies of its assignment's — `review_assignment_scope_fk` guarantees
           * they agree, so no join is needed to trust them. The candidate profile
           * join supplies the cycle scope until ADR 0008's schema change lands.
           */
          .select({ applicationId: review.applicationId })
          .from(review)
          .innerJoin(application, eq(application.id, review.applicationId))
          .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
          .where(
            and(
              eq(review.reviewerId, user.id),
              eq(review.status, "submitted"),
              eq(candidateProfile.cycleId, cycleId),
            ),
          );

  const resolved: ScopedUser = {
    ...caller,
    cycleId,
    assignedApplicationIds: [...new Set(assignments.map((row) => row.applicationId))],
    unblindedApplicationIds: [...new Set(unblinded.map((row) => row.applicationId))],
    visibleCandidateProfileIds: [],
  };

  return { ...resolved, visibleCandidateProfileIds: await visibleProfiles(resolved) };
}

/**
 * The profiles, in this cycle, behind applications the caller may read.
 *
 * A profile spans every committee somebody applied to, so it has no team of
 * its own to compile a rule from (ADR 0007). The rule for profiles is
 * therefore *derived*: compile the caller's `Application` read rule — the one
 * place that says which applications they see — and collect the profiles
 * behind the rows it admits. Restating "a director's teams, a reviewer's
 * assignments" here instead would be a second copy of the rule that decides
 * who reads an applicant's essays, and the copies would drift.
 *
 * `visibleCandidateProfileIds` is left empty in the ability compiled here. The
 * `Application` rules do not read it, so this is not circular, and an empty
 * set cannot widen anything.
 *
 * Narrowed to the cycle being acted in. A profile belongs to exactly one
 * cycle, and the `Application` rule is about teams, not cycles: on its own it
 * would also admit last season's applications to the same committee.
 */
async function visibleProfiles(resolved: ScopedUser): Promise<string[]> {
  if (resolved.cycleId === null) {
    return [];
  }

  let readable: SQL | undefined;
  try {
    readable = drizzleWhere(defineAbilityFor(resolved), "read", "Application", application);
  } catch (error) {
    // No `Application` rule at all — a question editor, the bootstrap admin,
    // an applicant. Nothing to read, so no profile, and no query.
    if (error instanceof NotPermittedError) {
      return [];
    }
    throw error;
  }

  const rows = await db
    .selectDistinct({ id: application.candidateProfileId })
    .from(application)
    .innerJoin(candidateProfile, eq(candidateProfile.id, application.candidateProfileId))
    .where(and(readable, eq(candidateProfile.cycleId, resolved.cycleId)));

  return rows.map((row) => row.id);
}
