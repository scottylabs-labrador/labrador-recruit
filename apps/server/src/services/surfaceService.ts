import type { User } from "@recruit/access-control";
import { permissionGrant, recruitmentCycle, recruitmentOpening } from "@recruit/db/schema";
import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";

import { db } from "../lib/db.ts";
import { boardOpenings, leadershipAccess, officeIsVacant } from "../lib/leadershipAccess.ts";

/** The destinations this account may enter, without exposing its raw roles. */
export interface AvailableSurfaces {
  applicant: true;
  staff: boolean;
  boardReviewer?: boolean;
  adminSetup: boolean;
  canAssignDirectors: boolean;
  /** The Director of ScottyLabs: reads every committee and manages developer access. */
  scottyLabsDirector?: boolean;
  /** May choose the Director of ScottyLabs and edit the Exec section of the leadership list. */
  canAppointDirector?: boolean;
  /** When the caller's developer access ends. */
  developerUntil?: string;
  staffCycles: { id: string; name: string }[];
}

export const surfaceService = {
  async getAvailableSurfaces(user: User): Promise<AvailableSurfaces> {
    const { board, director } = await leadershipAccess(user.id);
    const boardIds = new Set(board ? (await boardOpenings()).map((o) => o.cycleId) : []);
    const now = new Date();
    const grants = await db
      .select({
        cycleId: permissionGrant.cycleId,
        role: permissionGrant.role,
        scope: permissionGrant.scope,
        teamId: permissionGrant.teamId,
        expiresAt: permissionGrant.expiresAt,
      })
      .from(permissionGrant)
      .where(
        and(
          eq(permissionGrant.userId, user.id),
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
    const canAppointDirector = director || (user.role === "admin" && (await officeIsVacant()));
    const cycles =
      grants.length === 0 && !board
        ? []
        : await db
            .select({ id: recruitmentCycle.id, name: recruitmentCycle.name })
            .from(recruitmentCycle)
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
      // Bootstrap access is intentionally separate from applicant-data access.
      adminSetup: user.role === "admin" || canAssignDirectors || developer !== undefined,
      staffCycles,
    };
  },
};
