/**
 * The ability builder.
 *
 * Authorization is the entire security boundary here: the Keycloak realm has no
 * login form, so every Andrew ID at CMU authenticates and a valid session
 * proves only that the caller is some CMU person. These tests are therefore
 * mostly **negative**, and they are organised around the worked-example table
 * in `docs/authorization.md` section 2 — the cases that table exists because
 * people get wrong.
 *
 * The one to read first is "a reviewer with a grant and no assignments sees
 * nothing". A team-scoped reviewer grant conveys standing, not content.
 */
import { AbilityBuilder, createMongoAbility, type MongoAbility, subject } from "@casl/ability";
import { describe, expect, it } from "vitest";

import { defineAbilityFor, requirePresentFields } from "../src/abilities.ts";
import { ACTIONS, type Grant, type ScopedUser, type Subject } from "../src/types.ts";

const CYCLE = "cycle-1";
const LABRADOR = "team-labrador";
const DESIGN = "team-design";

function scoped(over: Partial<ScopedUser> = {}): ScopedUser {
  return {
    id: "someone",
    role: "user",
    cycleId: CYCLE,
    grants: [],
    assignedApplicationIds: [],
    unblindedApplicationIds: [],
    visibleCandidateProfileIds: [],
    ...over,
  };
}

/**
 * Tags a plain object with its subject type.
 *
 * CASL's third `can` argument is a *field name*, not a subject - passing an
 * object there throws rather than evaluating the condition, so every
 * conditional assertion needs a tagged instance. Worth a helper: the mistake
 * is easy to make and it fails loudly rather than silently passing.
 */
function on(type: Subject, attributes: Record<string, unknown>) {
  return subject(type, attributes as never);
}

function grant(role: Grant["role"], teamId: string | null = LABRADOR): Grant {
  return {
    role,
    scope: teamId === null ? "organization" : "team",
    teamId,
    cycleId: role === "org_admin" || role === "developer" ? null : CYCLE,
  };
}

describe("a CMU person with no grants", () => {
  const ability = defineAbilityFor(scoped());

  it("may not read an application", () => {
    // Gate 1 passes and gate 2 does not. This is every CMU student, which is
    // the default state of the entire university.
    expect(ability.can("read", "Application")).toBe(false);
  });

  it("may not read a form version, a review, or a grant", () => {
    expect(ability.can("read", "FormVersion")).toBe(false);
    expect(ability.can("read", "Review")).toBe(false);
    expect(ability.can("read", "PermissionGrant")).toBe(false);
  });

  it("may not create anything", () => {
    for (const subject of ["RecruitmentCycle", "Team", "Form", "Application"] as const) {
      expect(ability.can("create", subject)).toBe(false);
    }
  });
});

describe("the Keycloak admin group, with no grant", () => {
  /*
   * The row of the table most likely to be implemented wrongly.
   *
   * `role: "admin"` comes from the identity provider's `groups` claim and
   * exists to bootstrap: somebody has to create the first cycle and the first
   * grants before any grant exists. It conveys **no authority over applicant
   * data**, which is the whole reason authority lives in `permission_grant`.
   */
  const ability = defineAbilityFor(scoped({ role: "admin" }));

  it("may create a cycle and a team, so the platform can be set up at all", () => {
    expect(ability.can("create", "RecruitmentCycle")).toBe(true);
    expect(ability.can("create", "Team")).toBe(true);
    expect(ability.can("grant", "PermissionGrant")).toBe(true);
  });

  it("may not read an application", () => {
    // `docs/authorization.md` section 7: bootstrap authority is not applicant
    // access. An administrator who wants to read essays grants themselves a
    // role that says so, and that grant is audited.
    expect(ability.can("read", "Application")).toBe(false);
  });

  it("may not read a review or a candidate profile", () => {
    expect(ability.can("read", "Review")).toBe(false);
    expect(ability.can("read", "CandidateProfile")).toBe(false);
  });
});

describe("an organization admin", () => {
  const ability = defineAbilityFor(scoped({ grants: [grant("org_admin", null)] }));

  it("runs the cycle: cycles, teams, openings", () => {
    expect(ability.can("create", "RecruitmentCycle")).toBe(true);
    expect(ability.can("update", "RecruitmentCycle")).toBe(true);
    expect(ability.can("create", "RecruitmentOpening")).toBe(true);
  });

  it("owns the common form, publishing included", () => {
    expect(ability.can("update", on("Form", { teamId: null }))).toBe(true);
    /*
     * `publish` on **`Form`** is the gate the route actually checks, and the
     * first version of these rules granted it on `FormVersion` only - so an
     * organization admin could edit the common form and not publish it, which
     * no test caught until the route existed. Asserting the subject the gate
     * uses, not the one that reads well.
     */
    expect(ability.can("publish", on("Form", { teamId: null }))).toBe(true);
    expect(ability.can("publish", on("FormVersion", { teamId: null }))).toBe(true);
  });

  it("edits committee drafts while the committee retains creation and publication", () => {
    expect(ability.can("update", on("Form", { teamId: LABRADOR }))).toBe(true);
    expect(ability.can("create", on("Form", { teamId: LABRADOR }))).toBe(false);
    expect(ability.can("publish", on("Form", { teamId: LABRADOR }))).toBe(false);
  });

  it("releases decisions, which nobody else may do", () => {
    expect(ability.can("release", "Decision")).toBe(true);
  });

  it("appoints directors", () => {
    expect(ability.can("grant", "PermissionGrant")).toBe(true);
  });

  it("still may not read applicant data", () => {
    /*
     * The same rule as the admin group, and for the same reason. Running a
     * recruitment cycle is not reading the applications in it, and
     * `docs/authorization.md` section 5 says so explicitly: an org admin needs
     * a grant that says so.
     */
    expect(ability.can("read", "Application")).toBe(false);
    expect(ability.can("read", "Review")).toBe(false);
  });
});

/** Every subject that is, or leads straight to, something an applicant wrote. */
const APPLICANT_DATA: readonly Subject[] = [
  "Application",
  "CandidateProfile",
  "Review",
  "ReviewAssignment",
  "Decision",
  "File",
];

describe("the Director of ScottyLabs", () => {
  const holder = scoped({
    grants: [grant("org_admin", null)],
    directorOffice: "holder",
    visibleCandidateProfileIds: ["profile-1"],
  });
  const ability = defineAbilityFor(holder);

  it("reads every committee, by holding the office", () => {
    for (const teamId of [LABRADOR, DESIGN]) {
      expect(ability.can("read", on("Application", { id: "a", teamId }))).toBe(true);
      expect(ability.can("readPeerReview", on("Review", { teamId }))).toBe(true);
      expect(ability.can("read", on("Decision", { teamId }))).toBe(true);
      expect(ability.can("read", on("File", { teamId }))).toBe(true);
    }
    expect(ability.can("read", on("CandidateProfile", { id: "profile-1" }))).toBe(true);
    expect(ability.can("read", on("CandidateProfile", { id: "profile-2" }))).toBe(false);
  });

  it("changes nothing that carries somebody else's name", () => {
    for (const subjectName of APPLICANT_DATA)
      for (const action of ["create", "update", "delete", "assign"] as const)
        expect(ability.can(action, subjectName), `${action} ${subjectName}`).toBe(false);
    expect(ability.can("export", "Application")).toBe(false);
  });

  it("reads no applicants outside a cycle", () => {
    const outside = defineAbilityFor({ ...holder, cycleId: null });
    expect(outside.can("read", "Application")).toBe(false);
    expect(outside.can("grant", on("PermissionGrant", { teamId: null, role: "developer" }))).toBe(
      true,
    );
  });

  it("is the only one who issues developer access or fills the office", () => {
    const developerGrant = on("PermissionGrant", { teamId: null, role: "developer" });
    expect(ability.can("grant", developerGrant)).toBe(true);
    expect(ability.can("appoint", "Leadership")).toBe(true);
    expect(ability.can("update", on("Leadership", { section: "Exec" }))).toBe(true);
    const others = [
      scoped({ grants: [grant("org_admin", null)] }),
      scoped({ grants: [grant("committee_director")] }),
      scoped({ grants: [grant("developer", null)] }),
      scoped({ role: "admin" }),
    ];
    for (const user of others) {
      const other = defineAbilityFor(user);
      expect(other.can("grant", developerGrant)).toBe(false);
      expect(other.can("appoint", "Leadership")).toBe(false);
      expect(other.can("update", on("Leadership", { section: "Exec" }))).toBe(false);
      expect(other.can("delete", on("Leadership", { section: "Exec" }))).toBe(false);
    }
  });
});

describe("a developer", () => {
  // Sets a resolver bug might fill in. None of them may widen anything.
  const ability = defineAbilityFor(
    scoped({
      grants: [grant("developer", null)],
      assignedApplicationIds: ["a"],
      unblindedApplicationIds: ["a"],
      visibleCandidateProfileIds: ["profile-1"],
    }),
  );

  it("changes settings on every committee", () => {
    for (const action of ["read", "create", "update"] as const) {
      expect(ability.can(action, "RecruitmentCycle")).toBe(true);
      expect(ability.can(action, "Team")).toBe(true);
      expect(
        ability.can(action, on("RecruitmentOpening", { teamId: DESIGN, isSandbox: false })),
      ).toBe(true);
      expect(ability.can(action, on("Rubric", { teamId: DESIGN }))).toBe(true);
    }
    expect(ability.can("update", on("Form", { teamId: DESIGN }))).toBe(true);
    expect(ability.can("update", on("Form", { teamId: null }))).toBe(true);
  });

  it("may do nothing at all with anything an applicant wrote", () => {
    for (const subjectName of APPLICANT_DATA)
      for (const action of ACTIONS)
        expect(ability.can(action, subjectName), `${action} ${subjectName}`).toBe(false);
  });

  it("has no road to it either", () => {
    for (const subjectName of ["PermissionGrant", "Invitation", "Leadership"] as const)
      for (const action of ACTIONS)
        expect(ability.can(action, subjectName), `${action} ${subjectName}`).toBe(false);
    expect(ability.can("export", "RecruitmentCycle")).toBe(false);
    expect(ability.can("delete", "RecruitmentCycle")).toBe(false);
    expect(ability.can("publish", "Form")).toBe(false);
  });
});

describe("a committee director", () => {
  const ability = defineAbilityFor(scoped({ grants: [grant("committee_director")] }));

  it("reads their own committee's applications", () => {
    expect(ability.can("read", on("Application", { teamId: LABRADOR }))).toBe(true);
  });

  it("cannot read another committee's applications", () => {
    // The 404 row of the table. A Design director probing a Labrador id learns
    // nothing, because the predicate never matches the row.
    expect(ability.can("read", on("Application", { teamId: DESIGN }))).toBe(false);
  });

  it("publishes their own committee's form and not another's", () => {
    expect(ability.can("publish", on("FormVersion", { teamId: LABRADOR }))).toBe(true);
    expect(ability.can("publish", on("FormVersion", { teamId: DESIGN }))).toBe(false);
  });

  it("assigns reviewers within their own committee", () => {
    expect(ability.can("assign", on("ReviewAssignment", { teamId: LABRADOR }))).toBe(true);
    expect(ability.can("assign", on("ReviewAssignment", { teamId: DESIGN }))).toBe(false);
  });

  it("reads every review on their own committee, never blinded", () => {
    /*
     * Directors hold aggregate visibility, so independent review does not
     * blind them — `docs/authorization.md` section 4. Note there is no
     * `unblindedApplicationIds` in this caller's context at all: being a
     * director is sufficient.
     */
    expect(ability.can("read", on("Review", { teamId: LABRADOR }))).toBe(true);
    expect(ability.can("readPeerReview", on("Review", { teamId: LABRADOR }))).toBe(true);
  });

  it("may not appoint a director, including their own successor", () => {
    // Stated as an explicit prohibition in section 5. Letting a director
    // appoint a director makes the org admin's authority unenforceable.
    expect(ability.can("grant", on("PermissionGrant", { role: "committee_director" }))).toBe(false);
  });

  it("may appoint their own helpers", () => {
    expect(
      ability.can("grant", on("PermissionGrant", { role: "reviewer", teamId: LABRADOR })),
    ).toBe(true);
    expect(
      ability.can("grant", on("PermissionGrant", { role: "question_editor", teamId: LABRADOR })),
    ).toBe(true);
  });

  it("may not appoint a helper on another committee", () => {
    expect(ability.can("grant", on("PermissionGrant", { role: "reviewer", teamId: DESIGN }))).toBe(
      false,
    );
  });

  it("may not touch a cycle or release decisions", () => {
    expect(ability.can("update", "RecruitmentCycle")).toBe(false);
    expect(ability.can("release", "Decision")).toBe(false);
  });
});

describe("a question editor", () => {
  const ability = defineAbilityFor(scoped({ grants: [grant("question_editor")] }));

  it("reads and edits their committee's form", () => {
    expect(ability.can("read", on("Form", { teamId: LABRADOR }))).toBe(true);
    expect(ability.can("update", on("FormVersion", { teamId: LABRADOR }))).toBe(true);
  });

  it("may not publish a version", () => {
    /*
     * The narrowest grant in the model, and the one most likely to be widened
     * by accident. Publishing is irreversible — a published version is what
     * applicants answer against — so it is a director's act.
     */
    expect(ability.can("publish", on("FormVersion", { teamId: LABRADOR }))).toBe(false);
  });

  it("may never read an application or a review", () => {
    // Somebody who writes the questions has no business reading the answers,
    // and nothing in this role's purpose requires it.
    expect(ability.can("read", on("Application", { teamId: LABRADOR }))).toBe(false);
    expect(ability.can("read", on("Review", { teamId: LABRADOR }))).toBe(false);
    expect(ability.can("read", "CandidateProfile")).toBe(false);
  });

  it("may not edit another committee's form", () => {
    expect(ability.can("update", on("FormVersion", { teamId: DESIGN }))).toBe(false);
  });
});

describe("a reviewer with a grant and no assignments", () => {
  /*
   * **The row people get wrong.**
   *
   * A team-scoped reviewer grant conveys standing, not content. Without an
   * assignment this caller sees no applications whatsoever — not a filtered
   * list, not an anonymized one. Nothing.
   */
  const ability = defineAbilityFor(scoped({ grants: [grant("reviewer")] }));

  it("sees no applications at all", () => {
    expect(ability.can("read", on("Application", { teamId: LABRADOR, id: "app-1" }))).toBe(false);
  });

  it("sees no reviews", () => {
    expect(ability.can("read", on("Review", { teamId: LABRADOR, applicationId: "app-1" }))).toBe(
      false,
    );
  });
});

describe("a reviewer with assignments", () => {
  const ability = defineAbilityFor(
    scoped({
      id: "lhaddad",
      grants: [grant("reviewer")],
      assignedApplicationIds: ["app-1", "app-2"],
    }),
  );

  it("reads the applications assigned to them", () => {
    expect(ability.can("read", on("Application", { teamId: LABRADOR, id: "app-1" }))).toBe(true);
  });

  it("reads only their active current-scope assignment rows", () => {
    expect(
      ability.can(
        "read",
        on("ReviewAssignment", {
          teamId: LABRADOR,
          reviewerId: "lhaddad",
          applicationId: "app-1",
        }),
      ),
    ).toBe(true);
    expect(
      ability.can(
        "read",
        on("ReviewAssignment", {
          teamId: LABRADOR,
          reviewerId: "lhaddad",
          applicationId: "old-cycle-app",
        }),
      ),
    ).toBe(false);
  });

  it("updates only their active assigned work status", () => {
    expect(
      ability.can(
        "update",
        on("ReviewAssignment", {
          teamId: LABRADOR,
          reviewerId: "lhaddad",
          applicationId: "app-1",
        }),
      ),
    ).toBe(true);
    expect(
      ability.can(
        "update",
        on("ReviewAssignment", {
          teamId: LABRADOR,
          reviewerId: "lhaddad",
          applicationId: "old-cycle-app",
        }),
      ),
    ).toBe(false);
  });

  it("does not read an application on their own committee that is not assigned", () => {
    // Being on the committee is not enough, which is the entire point of the
    // assignment gate.
    expect(ability.can("read", on("Application", { teamId: LABRADOR, id: "app-99" }))).toBe(false);
  });

  it("does not read an assigned application if it belongs to another committee", () => {
    /*
     * Both conditions, not either. An assignment id set is per caller and not
     * per team, so without the team condition a stale or mistaken assignment
     * row would reach across committees.
     */
    expect(ability.can("read", on("Application", { teamId: DESIGN, id: "app-1" }))).toBe(false);
  });

  it("writes its own review and no one else's", () => {
    expect(ability.can("update", on("Review", { teamId: LABRADOR, reviewerId: "lhaddad" }))).toBe(
      true,
    );
    expect(ability.can("update", on("Review", { teamId: LABRADOR, reviewerId: "osorensen" }))).toBe(
      false,
    );
  });

  it("reads its own review even before submitting", () => {
    expect(ability.can("read", on("Review", { teamId: LABRADOR, reviewerId: "lhaddad" }))).toBe(
      true,
    );
  });
});

describe("independent review, the cross-row rule", () => {
  const blinded = defineAbilityFor(
    scoped({
      id: "lhaddad",
      grants: [grant("reviewer")],
      assignedApplicationIds: ["app-1"],
      unblindedApplicationIds: [],
    }),
  );

  const unblinded = defineAbilityFor(
    scoped({
      id: "lhaddad",
      grants: [grant("reviewer")],
      assignedApplicationIds: ["app-1"],
      unblindedApplicationIds: ["app-1"],
    }),
  );

  it("hides peer reviews on drafts", () => {
    expect(
      blinded.can(
        "readPeerReview",
        on("Review", {
          teamId: LABRADOR,
          applicationId: "app-1",
          reviewerId: "osorensen",
        }),
      ),
    ).toBe(false);
  });

  it("still hides a peer's review once the caller has submitted", () => {
    expect(
      unblinded.can(
        "readPeerReview",
        on("Review", {
          teamId: LABRADOR,
          applicationId: "app-1",
          reviewerId: "osorensen",
        }),
      ),
    ).toBe(false);
  });

  it("keeps all other applications private", () => {
    // Submitting one review does not open the rest of the committee's.
    expect(
      unblinded.can(
        "readPeerReview",
        on("Review", {
          teamId: LABRADOR,
          applicationId: "app-2",
          reviewerId: "osorensen",
        }),
      ),
    ).toBe(false);
  });
});

describe("candidate profiles", () => {
  /*
   * A profile spans every committee somebody applied to, so it has no single
   * team to compile a rule from. The resolver supplies the profiles behind
   * applications this caller can read — derived from the `Application` rule,
   * not restated — and the rule here is an ordinary `$in`. ADR 0007.
   */
  const profiles = ["profile-1", "profile-2"];

  it("lets a director read a profile in their resolved set, and no other", () => {
    const ability = defineAbilityFor(
      scoped({ grants: [grant("committee_director")], visibleCandidateProfileIds: profiles }),
    );

    expect(ability.can("read", on("CandidateProfile", { id: "profile-1" }))).toBe(true);
    expect(ability.can("read", on("CandidateProfile", { id: "profile-9" }))).toBe(false);
  });

  it("lets a reviewer read a profile in their resolved set, and no other", () => {
    const ability = defineAbilityFor(
      scoped({ grants: [grant("reviewer")], visibleCandidateProfileIds: profiles }),
    );

    expect(ability.can("read", on("CandidateProfile", { id: "profile-2" }))).toBe(true);
    expect(ability.can("read", on("CandidateProfile", { id: "profile-9" }))).toBe(false);
  });

  it("gives a reviewer with an empty set no profile at all", () => {
    // Standing is not content: the resolver gives an unassigned reviewer an
    // empty set, and an empty `$in` matches nothing.
    const ability = defineAbilityFor(scoped({ grants: [grant("reviewer")] }));

    expect(ability.can("read", on("CandidateProfile", { id: "profile-1" }))).toBe(false);
  });

  it("never lets a question editor read a profile, whatever the set says", () => {
    /*
     * The resolver would never hand a question editor a non-empty set, because
     * they cannot read an application. The role gate is here anyway, so that a
     * resolver bug widens nothing for the narrowest grant in the model.
     */
    const ability = defineAbilityFor(
      scoped({ grants: [grant("question_editor")], visibleCandidateProfileIds: profiles }),
    );

    expect(ability.can("read", on("CandidateProfile", { id: "profile-1" }))).toBe(false);
  });

  it("never lets the Keycloak admin group read a profile on the strength of a set", () => {
    const ability = defineAbilityFor(
      scoped({ role: "admin", visibleCandidateProfileIds: profiles }),
    );

    expect(ability.can("read", on("CandidateProfile", { id: "profile-1" }))).toBe(false);
  });

  it("allows reading a profile and nothing more", () => {
    const ability = defineAbilityFor(
      scoped({ grants: [grant("committee_director")], visibleCandidateProfileIds: profiles }),
    );

    // The common answers are the applicant's own. Staff read them; changing
    // them is the audited correction flow, which is not a grant.
    expect(ability.can("update", on("CandidateProfile", { id: "profile-1" }))).toBe(false);
    expect(ability.can("delete", on("CandidateProfile", { id: "profile-1" }))).toBe(false);
  });
});

describe("two grants on one caller", () => {
  const ability = defineAbilityFor(
    scoped({
      grants: [grant("committee_director", LABRADOR), grant("reviewer", DESIGN)],
      assignedApplicationIds: ["app-design-1"],
    }),
  );

  it("gives each team exactly the authority its own grant conveys", () => {
    // Director on Labrador: every application. Reviewer on Design: only the
    // assigned one. Holding both must not let either widen the other.
    expect(ability.can("read", on("Application", { teamId: LABRADOR, id: "app-lab-9" }))).toBe(
      true,
    );
    expect(ability.can("read", on("Application", { teamId: DESIGN, id: "app-design-1" }))).toBe(
      true,
    );
    expect(ability.can("read", on("Application", { teamId: DESIGN, id: "app-design-2" }))).toBe(
      false,
    );
  });

  it("does not let the reviewer grant publish Design's form", () => {
    expect(ability.can("publish", on("FormVersion", { teamId: DESIGN }))).toBe(false);
    expect(ability.can("publish", on("FormVersion", { teamId: LABRADOR }))).toBe(true);
  });
});

describe("a grant from another cycle", () => {
  it("conveys nothing in this one", () => {
    /*
     * Last season's director is not this season's director. The context
     * resolves grants for the cycle being acted in, and a grant naming a
     * different cycle is not in that set — asserted here so that a future
     * change to the resolver cannot quietly widen it.
     */
    const ability = defineAbilityFor(
      scoped({
        cycleId: CYCLE,
        grants: [{ role: "committee_director", scope: "team", teamId: LABRADOR, cycleId: "old" }],
      }),
    );

    expect(ability.can("read", on("Application", { teamId: LABRADOR }))).toBe(false);
    expect(ability.can("publish", on("FormVersion", { teamId: LABRADOR }))).toBe(false);
  });

  it("still conveys authority when the grant names no cycle at all", () => {
    // A cycle-independent grant is deliberate — `permission_grant.cycle_id` is
    // nullable for exactly this — and applies in whichever cycle is being
    // acted in.
    const ability = defineAbilityFor(
      scoped({
        cycleId: CYCLE,
        grants: [{ role: "committee_director", scope: "team", teamId: LABRADOR, cycleId: null }],
      }),
    );

    expect(ability.can("read", on("Application", { teamId: LABRADOR }))).toBe(true);
  });
});

describe("a condition never matches a subject that omits its field", () => {
  /*
   * CASL evaluates conditions with MongoDB semantics, where `{ field: null }`
   * matches an object whose field is null **or absent**. The organization
   * admin's common-form rule is `{ teamId: null }`, so before this
   * `forSubject("Form", {})` — a row passed without its team — satisfied it,
   * and with it any committee's form. `$ne` and `$nin` have the same shape: an
   * absent field is "not equal" to everything. Every one of those is a rule
   * failing *open* because a caller forgot an attribute.
   *
   * The rule this enforces: a condition that names a field matches only a
   * subject that carries that field. Forgetting an attribute now denies.
   */
  const orgAdmin = defineAbilityFor(scoped({ grants: [grant("org_admin", null)] }));

  it("does not let an org admin's common-form rule match a form passed without its team", () => {
    expect(orgAdmin.can("update", on("Form", {}))).toBe(false);
    expect(orgAdmin.can("publish", on("FormVersion", {}))).toBe(false);
  });

  it("still lets the org admin edit the common form when the team is given as null", () => {
    expect(orgAdmin.can("update", on("Form", { teamId: null }))).toBe(true);
  });

  it("allows committee draft edits only when the team is present", () => {
    expect(orgAdmin.can("update", on("Form", { teamId: LABRADOR }))).toBe(true);
    expect(orgAdmin.can("update", on("FormVersion", {}))).toBe(false);
  });

  it("limits a director's shared draft edits to the appointed cycle", () => {
    const grants = [grant("committee_director")];
    const director = defineAbilityFor(scoped({ grants }));
    const previous = defineAbilityFor(scoped({ grants, cycleId: "cycle-2" }));
    const shared = on("Form", { teamId: null });
    expect(director.can("update", shared)).toBe(true);
    expect(director.can("create", shared)).toBe(false);
    expect(director.can("publish", shared)).toBe(false);
    expect(previous.can("update", shared)).toBe(false);
  });

  it("denies a director whose subject omits the team, rather than guessing", () => {
    const director = defineAbilityFor(scoped({ grants: [grant("committee_director")] }));

    expect(director.can("read", on("Application", {}))).toBe(false);
  });

  it("closes the same hole for $ne and $nin, which absence would otherwise satisfy", () => {
    type Probe = MongoAbility<["read", "Thing" | { status?: string }]>;
    const { can, build } = new AbilityBuilder<Probe>(createMongoAbility);
    can("read", "Thing", { status: { $ne: "locked" } });
    can("read", "Thing", { status: { $nin: ["locked"] } });
    const ability = build({ conditionsMatcher: requirePresentFields });

    expect(ability.can("read", subject("Thing", {} as never))).toBe(false);
    expect(ability.can("read", subject("Thing", { status: "draft" } as never))).toBe(true);
    expect(ability.can("read", subject("Thing", { status: "locked" } as never))).toBe(false);
  });
});

describe("a guest", () => {
  it("can do nothing at all", () => {
    const ability = defineAbilityFor(scoped({ role: "guest" }));

    // An unknown token subject resolves to a guest rather than throwing, so
    // this is a reachable state and not a theoretical one.
    for (const subject of ["Application", "Form", "Review", "RecruitmentCycle"] as const) {
      expect(ability.can("read", subject)).toBe(false);
      expect(ability.can("update", subject)).toBe(false);
    }
  });
});

describe("the test cycle", () => {
  const cycle = (isSandbox: boolean) => on("RecruitmentCycle", { id: CYCLE, isSandbox });
  const everybody = {
    "the Keycloak admin group": scoped({ role: "admin" }),
    "an organization admin": scoped({ grants: [grant("org_admin", null)] }),
    "the Director of ScottyLabs": scoped({
      grants: [grant("org_admin", null)],
      directorOffice: "holder",
    }),
  };

  it.each(Object.entries(everybody))("is hidden from %s, who runs the real ones", (_, user) => {
    const ability = defineAbilityFor(user);
    for (const action of ["read", "create", "update"] as const) {
      expect(ability.can(action, cycle(false))).toBe(true);
      expect(ability.can(action, cycle(true))).toBe(false);
      for (const type of ["Team", "RecruitmentOpening"] as const)
        expect(ability.can(action, on(type, { teamId: DESIGN, isSandbox: true }))).toBe(false);
    }
    expect(ability.can("read", "Sandbox")).toBe(false);
  });

  it("is listed for a developer, whose settings role changes nothing in it", () => {
    const ability = defineAbilityFor(
      scoped({ grants: [grant("developer", null)], isDeveloper: true }),
    );
    expect(ability.can("read", cycle(true))).toBe(true);
    expect(ability.can("update", cycle(true))).toBe(false);
    expect(ability.can("update", "Sandbox")).toBe(true);
  });

  it("is run by a developer, who gains nothing over a real cycle or team", () => {
    const ability = defineAbilityFor(
      scoped({ grants: [grant("committee_director")], isDeveloper: true, runsSandbox: true }),
    );
    expect(ability.can("update", cycle(true))).toBe(true);
    expect(ability.can("release", "Decision")).toBe(true);
    expect(ability.can("publish", on("Form", { teamId: null }))).toBe(true);
    expect(ability.can("read", on("Application", { teamId: LABRADOR }))).toBe(true);

    expect(ability.can("read", cycle(false))).toBe(false);
    expect(ability.can("read", on("Application", { teamId: DESIGN }))).toBe(false);
    expect(ability.can("delete", cycle(true))).toBe(false);
    expect(ability.can("grant", on("PermissionGrant", { teamId: null, role: "developer" }))).toBe(
      false,
    );
  });

  it("gives a developer viewing as a reviewer the reviewer's rules and the way out", () => {
    const viewing = defineAbilityFor(scoped({ grants: [grant("reviewer")], isDeveloper: true }));
    const reviewer = defineAbilityFor(scoped({ grants: [grant("reviewer")] }));
    expect(viewing.rules.filter((rule) => rule.subject !== "Sandbox")).toEqual(reviewer.rules);
    expect(viewing.can("delete", "Sandbox")).toBe(true);
  });
});
