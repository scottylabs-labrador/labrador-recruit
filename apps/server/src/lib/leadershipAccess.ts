import {
  account,
  leadership,
  recruitDirector,
  recruitmentOpening,
  recruitmentCycle,
  team,
} from "@recruit/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { db } from "./db.ts";

export const directorOffice = "Director of ScottyLabs";
export const boardSection = "Senior Advisory Board";
export const boardTeams = [
  "design",
  "events",
  "finance",
  "foundry",
  "labrador",
  "outreach",
  "tech",
];
export const boardCycles = ["open", "closed", "reviewing"] as const;

// Resolve current appointments against an authenticated CMU account on every request.
export async function leadershipAccess(id: string, reader: Pick<typeof db, "select"> = db) {
  const [row] = await reader
    .select({ board: leadership.id, director: recruitDirector.office })
    .from(account)
    .leftJoin(
      leadership,
      and(eq(leadership.andrewId, account.userId), eq(leadership.section, boardSection)),
    )
    .leftJoin(
      recruitDirector,
      and(eq(recruitDirector.andrewId, account.userId), eq(recruitDirector.office, directorOffice)),
    )
    .where(and(eq(account.userId, id), eq(account.providerId, "keycloak")))
    .limit(1);
  return { board: Boolean(row?.board), director: Boolean(row?.director) };
}

/** Whether nobody holds the office, which is when the Keycloak admin group may fill it. */
export async function officeIsVacant() {
  const [row] = await db
    .select({ office: recruitDirector.office })
    .from(recruitDirector)
    .where(eq(recruitDirector.office, directorOffice));
  return row === undefined;
}

export function boardOpenings() {
  return db
    .select({ teamId: team.id, cycleId: recruitmentCycle.id })
    .from(recruitmentOpening)
    .innerJoin(team, eq(team.id, recruitmentOpening.teamId))
    .innerJoin(recruitmentCycle, eq(recruitmentCycle.id, recruitmentOpening.cycleId))
    .where(
      and(
        eq(recruitmentCycle.isSandbox, false),
        inArray(team.slug, boardTeams),
        inArray(recruitmentCycle.status, [...boardCycles]),
      ),
    );
}
