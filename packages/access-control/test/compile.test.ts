/**
 * Every rule compiles against the table it is about.
 *
 * `abilities.test.ts` evaluates rules in JavaScript against hand-built objects,
 * and an object can carry any field. A table cannot: a condition on `teamId`
 * against a table with no `team_id` makes `drizzleWhere` throw "Unknown column
 * in permission condition" at request time. Five subjects shipped in that
 * state with every pure test green, because nothing compiled the rules against
 * the schema. This does, for every persona and every subject.
 *
 * Throwing is the safe failure — the request dies with a 500 rather than
 * returning rows — so the known cases below are asserted to throw, not
 * skipped. Fixing one makes its assertion fail, which is the prompt to delete
 * it from the list.
 */
import {
  application,
  candidateProfile,
  file,
  form,
  formVersion,
  invitation,
  leadership,
  permissionGrant,
  recruitmentCycle,
  recruitmentOpening,
  review,
  reviewAssignment,
  rubric,
  team,
} from "@recruit/db/schema";
import type { PgTableWithColumns, TableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { defineAbilityFor } from "../src/abilities.ts";
import { drizzleWhere, NotPermittedError } from "../src/drizzle.ts";
import type { Action, Grant, ScopedUser, Subject } from "../src/types.ts";
import { ACTIONS, SUBJECTS } from "../src/types.ts";

const CYCLE = "00000000-0000-4000-8000-0000000000c1";
const LABRADOR = "00000000-0000-4000-8000-00000000000a";

/*
 * The table each subject's rows live in.
 *
 * `Decision` has none yet: a decision is a status event on an application, and
 * which table its rules compile against is #27's to settle. It is the only
 * subject absent here, and the test below fails if another goes missing.
 */
const TABLES = {
  RecruitmentCycle: recruitmentCycle,
  Team: team,
  RecruitmentOpening: recruitmentOpening,
  Form: form,
  FormVersion: formVersion,
  CandidateProfile: candidateProfile,
  Application: application,
  Rubric: rubric,
  ReviewAssignment: reviewAssignment,
  Review: review,
  PermissionGrant: permissionGrant,
  Invitation: invitation,
  Leadership: leadership,
  File: file,
} as const;

const UNMAPPED: readonly Subject[] = ["Decision", "Sandbox"];

/*
 * Rules that do not compile against their table, each with the reason.
 *
 * Two are debt on tables this track does not own, raised with Track A rather
 * than fixed here. One is not debt at all.
 */
const KNOWN_UNCOMPILABLE: Partial<Record<Subject, { actions: readonly Action[]; why: string }>> = {
  FormVersion: {
    actions: ["read", "create", "update", "publish"],
    why:
      "`form_version` reaches its team through `form_id` and carries no `team_id`. " +
      "Nothing calls drizzleWhere on it today — the forms service checks the parent " +
      "`Form` — but the rules are written as if it did.",
  },
  File: {
    actions: ["read"],
    why:
      "`file` carries no `team_id`, and `application_id` is never set by any service, " +
      "so the reviewer rule's `applicationId` would match nothing either. Staff " +
      "download is `TODO(#10)` in fileService.",
  },
  Invitation: {
    actions: ["create"],
    why:
      "Not debt. The condition names `role`, which lives on `invitation_role`, one " +
      "row per requested role. `create` is a Tier-2 predicate checked per role before " +
      "the insert, and is never compiled into a WHERE clause.",
  },
};

function grant(role: Grant["role"]): Grant {
  return role === "org_admin" || role === "developer"
    ? { role, scope: "organization", teamId: null, cycleId: null }
    : { role, scope: "team", teamId: LABRADOR, cycleId: CYCLE };
}

function scoped(over: Partial<ScopedUser>): ScopedUser {
  // Non-empty sets, so every `$in` compiles with values rather than
  // short-circuiting to `false` before the column is ever looked up.
  return {
    id: "someone",
    role: "user",
    cycleId: CYCLE,
    grants: [],
    assignedApplicationIds: ["00000000-0000-4000-8000-0000000000a2"],
    unblindedApplicationIds: ["00000000-0000-4000-8000-0000000000a2"],
    visibleCandidateProfileIds: ["00000000-0000-4000-8000-0000000000f1"],
    ...over,
  };
}

const PERSONAS: Record<string, ScopedUser> = {
  "the Keycloak admin group": scoped({ role: "admin" }),
  "an organization admin": scoped({ grants: [grant("org_admin")] }),
  "a committee director": scoped({ grants: [grant("committee_director")] }),
  "a question editor": scoped({ grants: [grant("question_editor")] }),
  "a reviewer": scoped({ grants: [grant("reviewer")] }),
  "a developer": scoped({ grants: [grant("developer")] }),
  "a developer running the test cycle": scoped({
    grants: [grant("committee_director")],
    isDeveloper: true,
    runsSandbox: true,
  }),
  "the Director of ScottyLabs": scoped({
    grants: [grant("org_admin")],
    directorOffice: "holder",
  }),
  "the Keycloak admin group, with the office empty": scoped({
    role: "admin",
    directorOffice: "vacant",
  }),
};

/** Compiles, or reports why not. `NotPermittedError` means "no rule", which is fine. */
function attempt(ability: ReturnType<typeof defineAbilityFor>, action: Action, subject: Subject) {
  try {
    // A union of table types does not unify with the compiler's generic, and
    // the compiler only reads the columns by name, which is what is under test.
    const table = TABLES[
      subject as keyof typeof TABLES
    ] as unknown as PgTableWithColumns<TableConfig>;
    drizzleWhere(ability, action, subject, table);
    return "compiled";
  } catch (error) {
    if (error instanceof NotPermittedError) {
      return "no rule";
    }
    return (error as Error).message;
  }
}

describe("the subject-to-table map", () => {
  it("covers every subject but the ones named as unmapped", () => {
    const mapped = Object.keys(TABLES);
    expect([...mapped, ...UNMAPPED].sort()).toEqual([...SUBJECTS].sort());
  });
});

const stillFailing = new Set<string>();

for (const [persona, user] of Object.entries(PERSONAS)) {
  describe(persona, () => {
    const ability = defineAbilityFor(user);

    for (const subject of Object.keys(TABLES) as Subject[]) {
      for (const action of ACTIONS) {
        const outcome = attempt(ability, action, subject);
        const compiles = outcome === "compiled" || outcome === "no rule";
        const known = KNOWN_UNCOMPILABLE[subject]?.actions.includes(action) ?? false;

        if (known && !compiles) {
          stillFailing.add(`${action} ${subject}`);
          it(`fails loudly on ${action} ${subject} — known, see KNOWN_UNCOMPILABLE`, () => {
            // Loud, not open: the request dies rather than returning rows.
            expect(outcome).toMatch(/^Unknown column in permission condition: /);
          });
        } else {
          it(`compiles ${action} ${subject}`, () => {
            expect(compiles ? "ok" : outcome).toBe("ok");
          });
        }
      }
    }
  });
}

describe("the known-uncompilable list", () => {
  it("names only rules that still fail for somebody", () => {
    // A rule fixed for every persona is no longer debt; delete its entry so the
    // list stays a true account of what does not compile.
    const listed = Object.entries(KNOWN_UNCOMPILABLE).flatMap(([subject, entry]) =>
      entry!.actions.map((action) => `${action} ${subject}`),
    );
    expect(listed.filter((rule) => !stillFailing.has(rule))).toEqual([]);
  });
});

describe("the review tables, specifically", () => {
  /*
   * The subjects this change made compile, spelled out so a regression names
   * them rather than surfacing as one cell in the matrix above.
   */
  it.each([
    ["a committee director", "read", "Rubric"],
    ["a committee director", "read", "ReviewAssignment"],
    ["a committee director", "read", "Review"],
    ["a committee director", "readPeerReview", "Review"],
    ["a committee director", "read", "CandidateProfile"],
    ["a reviewer", "read", "Rubric"],
    ["a reviewer", "read", "Review"],
    ["a reviewer", "read", "CandidateProfile"],
  ] as const)("%s compiles %s %s", (persona, action, subject) => {
    expect(attempt(defineAbilityFor(PERSONAS[persona]!), action, subject)).toBe("compiled");
  });
});
