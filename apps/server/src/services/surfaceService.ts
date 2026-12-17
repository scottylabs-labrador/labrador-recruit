import type { User } from "@recruit/access-control";
import { permissionGrant } from "@recruit/db/schema";
import { and, eq, gt, isNull, or } from "drizzle-orm";

import { db } from "../lib/db.ts";

/** The destinations this account may enter, without exposing its raw roles. */
export interface AvailableSurfaces {
  applicant: true;
  staff: boolean;
  adminSetup: boolean;
}

export const surfaceService = {
  async getAvailableSurfaces(user: User): Promise<AvailableSurfaces> {
    const now = new Date();
    const grants = await db
      .select({ id: permissionGrant.id })
      .from(permissionGrant)
      .where(
        and(
          eq(permissionGrant.userId, user.id),
          isNull(permissionGrant.revokedAt),
          or(isNull(permissionGrant.expiresAt), gt(permissionGrant.expiresAt, now)),
        ),
      )
      .limit(1);

    return {
      applicant: true,
      staff: grants.length > 0,
      // Bootstrap access is intentionally separate from applicant-data access.
      adminSetup: user.role === "admin",
    };
  },
};
