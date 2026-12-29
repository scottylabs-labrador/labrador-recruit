import type { User } from "@recruit/access-control";
import { permissionGrant, recruitmentCycle, recruitmentOpening, team } from "@recruit/db/schema";
import { and, asc, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";

import { db } from "../lib/db.ts";
import { boardOpenings, leadershipAccess, officeIsVacant } from "../lib/leadershipAccess.ts";
import { cycleNow, sandboxStanding } from "../lib/sandbox.ts";
import type { SandboxRole } from "./sandboxService.ts";

/** The destinations this account may enter, without exposing its raw roles. */
export interface AvailableSurfaces {
  applicant: true;
  staff: boolean;
  boardReviewer?: boolean;
  /** Reviews applications and runs nothing, so the committee pages have nothing for them. */
  reviewerOnly?: boolean;
  adminSetup: boolean;
  canAssignDirectors: boolean;
  /** The Director of ScottyLabs: reads every committee and manages developer access. */
  scottyLabsDirector?: boolean;
  /** May choose the Director of ScottyLabs and edit the Exec section of the leadership list. */
  canAppointDirector?: boolean;
  /** When the caller's developer access ends. */
  developerUntil?: string;
  /** The test cycle, for a developer, and the role they are seeing it as. ADR 0014. */
  testCycle?: TestCycleSurface;
  staffCycles: { id: string; name: string }[];
}

export interface TestCycleSurface {
  id: string;
  /** The date and time in the test cycle. */
  now: string;
  timeZone: string;
  view: { role: SandboxRole; teamName: string | null } | null;
}

async function testCycleSurface(userId: string, now: Date) {
  const standing = await sandboxStanding(userId, now);
  if (!standing.isDeveloper || !standing.cycleId) return null;
  const [cycle] = await db
    .select()
    .from(recruitmentCycle)
    .where(eq(recruitmentCycle.id, standing.cycleId));
  if (!cycle) return null;
  const [viewed] = standing.view?.teamId
    ? await db.select({ name: team.name }).from(team).where(eq(team.id, standing.view.teamId))
    : [];
  const surface: TestCycleSurface = {
    id: cycle.id,
    now: cycleNow(cycle, now).toISOString(),
    timeZone: cycle.timeZone,
    view: standing.view ? { role: standing.view.role, teamName: viewed?.name ?? null } : null,
  };
  return { surface, staffCycle: { id: cycle.id, name: cycle.name } };
}

export const surfaceService = {
  async getAvailableSurfaces(user: User): Promise<AvailableSurfaces> {
    const now = new Date();
    const test = await testCycleSurface(user.id, now);
    const { board, director } = await leadershipAccess(user.id);
    const boardIds = new Set(board ? (await boardOpenings()).map((o) => o.cycleId) : []);
    const grants = await db
      .select({
        cycleId: permissionGrant.cycleId,
        role: permissionGrant.role,
        scope: permissionGrant.scope,
        teamId: permissionGrant.teamId,
        expiresAt: permissionGrant.expiresAt,
      })
      .from(permissionGrant)
      .leftJoin(recruitmentCycle, eq(recruitmentCycle.id, permissionGrant.cycleId))
      .where(
        and(
          eq(permissionGrant.userId, user.id),
          // Work given inside the test cycle is not a staff role anywhere else.
          or(isNull(recruitmentCycle.id), ne(recruitmentCycle.isSandbox, true)),
          isNull(permissionGrant.revokedAt),
          or(isNull(permissionGrant.expiresAt), gt(permissionGrant.expiresAt, now)),
        ),
      );

    if (director)
      grants.push({
        role: "org_admin",
        scope: "organization",
        teamId: null,
        cycleId: null,
        expiresAt: null,
      });
    const developer = grants.find((grant) => grant.role === "developer");
    if (test?.surface.view) {
      // Only what the role they are viewing as would be offered.
      const staff = test.surface.view.role !== "applicant";
      return {
        applicant: true,
        staff,
        adminSetup: false,
        ...(test.surface.view.role === "reviewer" ? { reviewerOnly: true } : {}),
        canAssignDirectors: false,
        ...(developer?.expiresAt ? { developerUntil: developer.expiresAt.toISOString() } : {}),
        testCycle: test.surface,
        staffCycles: staff ? [test.staffCycle] : [],
      };
    }
    const canAppointDirector = director || (user.role === "admin" && (await officeIsVacant()));
    const cycles =
      grants.length === 0 && !board
        ? []
        : await db
            .select({ id: recruitmentCycle.id, name: recruitmentCycle.name })
            .from(recruitmentCycle)
            .where(eq(recruitmentCycle.isSandbox, false))
            .orderBy(asc(recruitmentCycle.name));

    const teamIds = [
      ...new Set(
        grants
          .filter((grant) => grant.scope === "team" && grant.teamId !== null)
          .map((grant) => grant.teamId!),
      ),
    ];
    const openings =
      teamIds.length === 0
        ? []
        : await db
            .select({ cycleId: recruitmentOpening.cycleId, teamId: recruitmentOpening.teamId })
            .from(recruitmentOpening)
            .where(inArray(recruitmentOpening.teamId, teamIds));

    const staffCycles = cycles.filter(
      (cycle) =>
        boardIds.has(cycle.id) ||
        grants.some((grant) => {
          if (grant.cycleId !== null && grant.cycleId !== cycle.id) return false;
          if (grant.scope === "organization") return true;
          return openings.some(
            (opening) => opening.teamId === grant.teamId && opening.cycleId === cycle.id,
          );
        }),
    );

    const canAssignDirectors = grants.some(
      (grant) => grant.role === "org_admin" && grant.cycleId === null,
    );
    return {
      canAssignDirectors,
      applicant: true,
      ...(board ? { boardReviewer: true } : {}),
      ...(director ? { scottyLabsDirector: true } : {}),
      ...(canAppointDirector ? { canAppointDirector: true } : {}),
      ...(developer?.expiresAt ? { developerUntil: developer.expiresAt.toISOString() } : {}),
      staff: grants.length > 0,
      ...(grants.length > 0 && grants.every((grant) => grant.role === "reviewer")
        ? { reviewerOnly: true }
        : {}),
      // Bootstrap access is intentionally separate from applicant-data access.
      adminSetup: user.role === "admin" || canAssignDirectors || developer !== undefined,
      ...(test ? { testCycle: test.surface } : {}),
      staffCycles: test ? [...staffCycles, test.staffCycle] : staffCycles,
    };
  },
};
