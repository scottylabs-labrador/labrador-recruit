import type { ConditionsMatcher, MongoAbility, MongoQuery } from "@casl/ability";
import { AbilityBuilder, createMongoAbility, mongoQueryMatcher, subject } from "@casl/ability";
import { CompoundCondition, type Condition, FieldCondition } from "@ucast/core";

import type { Action, Grant, GrantRole, ScopedUser, Subject } from "./types.ts";

/**
 * The columns rules are written about, across every subject.
 *
 * CASL needs the field shape to type a condition: with a bare string union for
 * subjects it has nothing to merge, so `$in: string[]` narrows to `never[]` and
 * every conditional rule fails to compile. Declaring the attributes once gives
 * the builder real checking — a typo in `teamId` is now a type error rather
 * than a rule that silently matches nothing, which is the worst possible
 * failure here because it fails *open* on a deny-by-default list only when the
 * rule was meant to be the restriction.
 *
 * Every field is a column on some scoped table, and each is in
 * `docs/adr/0006-team-scope-compiles-from-a-denormalized-column.md`'s sense:
 * carried on the row so the rule compiles against it.
 */
export interface SubjectAttributes {
  id?: string;
  /** Null is meaningful: a `Form` with no team is the common form. */
  teamId?: string | null;
  cycleId?: string;
  applicationId?: string;
  reviewerId?: string;
  role?: GrantRole;
  /** A `Leadership` entry's part of the list, such as "Exec". */
  section?: string;
  /** Whether a cycle, team or opening belongs to the test cycle. ADR 0014. */
  isSandbox?: boolean;
}

/** The part of the leadership list the Director of ScottyLabs is appointed from. */
export const EXEC_SECTION = "Exec";

export type AppAbility = MongoAbility<[Action, Subject | SubjectAttributes]>;

/**
 * Tags a row's attributes with the subject they belong to.
 *
 * Exported so callers never import CASL directly: this package owns the
 * mechanism, and a server or browser that reached past it for `subject()`
 * would be one upgrade away from a different problem. It also removes the
 * easiest mistake with this API — CASL's third `can` argument is a *field
 * name*, so passing a plain object there throws rather than evaluating the
 * condition.
 */
export function forSubject(type: Subject, attributes: SubjectAttributes): unknown {
  return subject(type, attributes as never);
}

/** Every field a condition names, through `and` / `or` / `not`. */
function fieldsOf(condition: Condition | undefined, into: Set<string> = new Set()): Set<string> {
  if (condition instanceof FieldCondition) {
    // A dotted path is only as present as its first segment.
    into.add(condition.field.split(".")[0]!);
  } else if (condition instanceof CompoundCondition) {
    for (const child of condition.value) {
      fieldsOf(child, into);
    }
  }
  return into;
}

/**
 * CASL's MongoDB matcher, except that a condition never matches a subject that
 * omits a field it names.
 *
 * MongoDB semantics treat an absent field as matching `{ field: null }`, and as
 * satisfying `$ne` and `$nin`. Here that is a rule failing **open** whenever a
 * caller forgets an attribute: the organization admin's common-form rule is
 * `{ teamId: null }`, so `forSubject("Form", {})` — any form passed without
 * its team — satisfied it. Requiring presence turns every such slip into a
 * denial, and it is decided here, once, rather than by every call site
 * remembering every field.
 *
 * Only the JavaScript evaluation changes. The AST is the inner matcher's, so
 * `drizzleWhere` compiles exactly what it did; SQL has no "absent" — a column
 * either exists, or the compiler throws.
 */
export const requirePresentFields: ConditionsMatcher<MongoQuery> = (conditions) => {
  const matches = mongoQueryMatcher(conditions);
  const fields = [...fieldsOf(matches.ast as Condition | undefined)];

  function matchesWhenPresent(object: Record<string, unknown>): boolean {
    return (
      typeof object === "object" &&
      object !== null &&
      fields.every((field) => Object.hasOwn(object, field)) &&
      matches(object)
    );
  }

  /*
   * CASL compiles rules from the `ast` it reads off the matcher, so the
   * wrapper must carry it. It is a non-enumerable own property — `Object.assign`
   * silently drops it, and every conditional rule then fails to compile — so
   * the descriptors are copied, not the values.
   */
  for (const key of Object.getOwnPropertyNames(matches)) {
    if (key !== "length" && key !== "name" && key !== "prototype") {
      Object.defineProperty(
        matchesWhenPresent,
        key,
        Object.getOwnPropertyDescriptor(matches, key) as PropertyDescriptor,
      );
    }
  }
  return matchesWhenPresent as ReturnType<ConditionsMatcher<MongoQuery>>;
};

/**
 * Whether a grant applies in the cycle being acted in.
 *
 * A grant naming a different cycle conveys nothing: last season's director is
 * not this season's director. `cycle_id` is nullable for grants deliberately
 * independent of any one cycle, and those apply in whichever cycle the caller
 * is acting in.
 */
function appliesToCycle(grant: Grant, cycleId: string | null): boolean {
  return grant.cycleId === null || grant.cycleId === cycleId;
}

/** The teams a caller holds a given role over, in this cycle. */
function teamsFor(user: ScopedUser, role: GrantRole): string[] {
  return user.grants
    .filter(
      (grant) =>
        grant.role === role &&
        grant.scope === "team" &&
        grant.teamId !== null &&
        appliesToCycle(grant, user.cycleId),
    )
    .map((grant) => grant.teamId as string);
}

/**
 * What organization-wide authority reaches. The test cycle is not part of it, so
 * no list of real cycles or teams has to remember to leave it out. ADR 0014.
 */
const REAL = { isSandbox: false };
const SANDBOX = { isSandbox: true };

function hasOrgRole(user: ScopedUser, role: GrantRole): boolean {
  return user.grants.some(
    (grant) =>
      grant.role === role && grant.scope === "organization" && appliesToCycle(grant, user.cycleId),
  );
}

/**
 * The rules for one caller, compiled from their live grants.
 *
 * Pure: no database, no clock, no request. Everything variable — which grants
 * are live, which applications are assigned, which are unblinded — is resolved
 * before this is called and arrives in `ScopedUser`. That is what lets the same
 * rules run in the browser to hide a button and on the server to refuse the
 * request, which is the only reliable way to keep those two agreeing.
 *
 * **Deny by default.** Nothing is allowed that is not written here, and there
 * is no `allow("manage", "all")` for any role — not even an organization admin.
 * Authority over applicant data comes from a grant that says so, and bootstrap
 * authority deliberately is not one. See `docs/authorization.md` sections 5
 * and 7.
 *
 * Team scope is expressed as a condition on `teamId`, which every scoped table
 * carries as a denormalized column guaranteed by a composite foreign key —
 * every one except those `test/compile.test.ts` lists as known not to compile,
 * which fail loudly rather than open. That decision and its reasoning are [ADR
 * 0006](../../../docs/adr/0006-team-scope-compiles-from-a-denormalized-column.md);
 * the short version is that a rule which only half-compiles moves team scope
 * back into call-site discipline, and the call site that forgets it returns
 * every committee's applications while looking correct.
 */
export function defineAbilityFor(user: ScopedUser): AppAbility {
  const { can, build } = new AbilityBuilder<AppAbility>(createMongoAbility);

  if (user.role === "guest") {
    // Nothing. An unknown token subject resolves to a guest rather than
    // throwing, so this is a reachable state.
    return build({ conditionsMatcher: requirePresentFields });
  }

  /*
   * Bootstrap, from the identity provider's `groups` claim.
   *
   * Somebody has to create the first cycle and the first grant before any
   * grant exists. This conveys **no authority over applicant data** — see the
   * tests, which assert that explicitly, and section 7.
   */
  if (user.role === "admin") {
    can(["read", "create", "update"], "RecruitmentCycle", REAL);
    can(["read", "create", "update"], "Team", REAL);
    can(["read", "create", "update"], "RecruitmentOpening", REAL);
    can("read", "PermissionGrant");
    can("grant", "PermissionGrant", { teamId: null, role: "org_admin" });

    // Somebody has to appoint the first Director, and only while there is none.
    if (user.directorOffice === "vacant") {
      can(["read", "update", "delete", "appoint"], "Leadership");
    }
  }

  if (hasOrgRole(user, "org_admin")) {
    can(["read", "create", "update", "delete"], "RecruitmentCycle", REAL);
    can(["read", "create", "update", "delete"], "Team", REAL);
    can(["read", "create", "update", "delete"], "RecruitmentOpening", REAL);

    /*
     * Only the organization owns publication of the common form.
     *
     * `teamId: null` is what makes a form common — the database enforces it
     * with a check constraint — so this condition is the same statement the
     * schema makes.
     */
    can(["read", "create", "update", "publish"], "Form", { teamId: null });
    can(["read", "create", "update", "publish"], "FormVersion", { teamId: null });

    // Help with existing committee drafts. The committee still creates and publishes its form.
    can(["read", "update"], "Form", { teamId: { $ne: null } });
    can(["read", "update"], "FormVersion", { teamId: { $ne: null } });

    // Organization admins manage scoring criteria without getting access to applications.
    can(["read", "create", "update"], "Rubric");

    // Releasing decisions is the organization's act and nobody else's: it is
    // what turns a recorded outcome into something an applicant can see.
    can("release", "Decision");
    can(["read"], "PermissionGrant");
    can("grant", "PermissionGrant", { teamId: { $ne: null }, role: "committee_director" });
    /*
     * The list, except the part the Director is appointed from.
     *
     * The office reads every committee's applicants. An organization admin who
     * could add themselves to that section and then appoint themselves would
     * hold what this role is defined not to. ADR 0013.
     */
    can("read", "Leadership");
    can(["update", "delete"], "Leadership", { section: { $ne: EXEC_SECTION } });
    can(["read", "delete"], "Invitation");
    can("create", "Invitation", { teamId: { $ne: null }, role: "committee_director" });
    can("export", "RecruitmentCycle", REAL);
  }

  /*
   * The Director of ScottyLabs, by holding the office (ADR 0013).
   *
   * Everything an organization admin does comes from the `org_admin` grant the
   * resolver adds. This block is what the office adds to it: reading every
   * committee. **Reading only.** They do not rewrite a review, an answer or a
   * committee's decision, because each of those carries somebody else's name.
   */
  const holdsOffice = user.directorOffice === "holder";
  if (holdsOffice) {
    can(["read", "update", "delete", "appoint"], "Leadership");
    can("grant", "PermissionGrant", { teamId: null, role: "developer" });
    // Applicants belong to a cycle. Outside one there is nothing to scope to.
    if (user.cycleId !== null) {
      can("read", "Application");
      can("read", "ReviewAssignment");
      can(["read", "readPeerReview"], "Review");
      can("read", "Decision");
      can("read", "File");
    }
  }

  /*
   * A developer: configuration everywhere, applicant data nowhere (ADR 0013).
   *
   * **What is missing is the point.** No `Application`, `CandidateProfile`,
   * `Review`, `ReviewAssignment`, `Decision` or `File`, and none of the roads to
   * them: no granting, no invitations, no leadership list, no release, no
   * export. Publishing is absent too, because applicants answer what is
   * published and it cannot be withdrawn.
   */
  if (hasOrgRole(user, "developer")) {
    can(["read", "create", "update"], "RecruitmentCycle", REAL);
    // So that the test cycle is in their list of cycles, and in nobody else's.
    can("read", "RecruitmentCycle", SANDBOX);
    can(["read", "create", "update"], "Team", REAL);
    can(["read", "create", "update"], "RecruitmentOpening", REAL);
    can(["read", "create", "update"], "Form", { teamId: null });
    can(["read", "create", "update"], "FormVersion", { teamId: null });
    can(["read", "update"], "Form", { teamId: { $ne: null } });
    can(["read", "update"], "FormVersion", { teamId: { $ne: null } });
    can(["read", "create", "update"], "Rubric");
  }

  /*
   * The test cycle (ADR 0014).
   *
   * Its controls need the developer grant and nothing else, so they survive a
   * view. Running it adds what belongs to the whole cycle; each test committee
   * comes from a director grant the resolver makes, so it meets the same rules a
   * real director does.
   */
  if (user.isDeveloper === true) {
    can(["read", "update", "delete"], "Sandbox");
  }
  if (user.runsSandbox === true) {
    can(["read", "update"], "RecruitmentCycle", SANDBOX);
    can("read", "Team", SANDBOX);
    can(["read", "update"], "RecruitmentOpening", SANDBOX);
    can(["read", "create", "update", "publish"], "Form", { teamId: null });
    can(["read", "create", "update", "publish"], "FormVersion", { teamId: null });
    can("release", "Decision");
  }

  const directs = teamsFor(user, "committee_director");
  if (directs.length > 0) {
    // Directors in this cycle may collaborate on its existing shared draft.
    can(["read", "update"], "Form", { teamId: null });
    can(["read", "update"], "FormVersion", { teamId: null });
    can(["read", "update"], "RecruitmentOpening", {
      teamId: { $in: directs },
      cycleId: user.cycleId ?? "",
    });
    can(["read", "create", "update", "publish"], "Form", { teamId: { $in: directs } });
    can(["read", "create", "update", "publish"], "FormVersion", { teamId: { $in: directs } });
    can(["read", "update"], "Application", { teamId: { $in: directs } });
    can(["read", "create", "update"], "Rubric", { teamId: { $in: directs } });
    can(["read", "create", "update", "assign", "delete"], "ReviewAssignment", {
      teamId: { $in: directs },
    });

    /*
     * Directors are never blinded.
     *
     * They hold aggregate visibility over their committee, which is what the
     * job is — comparing applicants is the task. Section 4 says so, and the
     * absence of any `unblindedApplicationIds` condition here is the
     * implementation of it.
     */
    can(["read", "readPeerReview"], "Review", { teamId: { $in: directs } });
    can(["read", "update"], "Decision", { teamId: { $in: directs } });
    can("export", "Application", { teamId: { $in: directs } });
    can("read", "File", { teamId: { $in: directs } });

    /*
     * Helpers only, and never a director.
     *
     * A director appointing a director — including a successor — would make
     * the organization admin's authority unenforceable, so the role is in the
     * condition. Section 5 states this as an explicit prohibition.
     */
    can("grant", "PermissionGrant", {
      teamId: { $in: directs },
      role: { $in: ["question_editor", "reviewer"] },
    });
    can("create", "Invitation", {
      teamId: { $in: directs },
      role: { $in: ["question_editor", "reviewer"] },
    });
    can("delete", "Invitation", { teamId: { $in: directs } });
  }

  const edits = teamsFor(user, "question_editor");
  if (edits.length > 0) {
    can("read", "RecruitmentOpening", {
      teamId: { $in: edits },
      cycleId: user.cycleId ?? "",
    });
    /*
     * The narrowest grant in the model: the questions, and nothing else.
     *
     * No `publish` — a published version is what applicants answer against and
     * cannot be withdrawn, so it is a director's act. And no `Application`,
     * no `CandidateProfile`, no `Review`: somebody who writes the questions
     * has no business reading the answers, and nothing in the role requires
     * it. This is the grant most likely to be widened by accident.
     */
    can(["read", "create", "update"], "Form", { teamId: { $in: edits } });
    can(["read", "create", "update"], "FormVersion", { teamId: { $in: edits } });
    can("read", "Rubric", { teamId: { $in: edits } });
  }

  const reviews = teamsFor(user, "reviewer");
  if (reviews.length > 0) {
    can("read", "Rubric", { teamId: { $in: reviews } });

    // The reviewer queue is limited to this caller's assignments. The
    // corresponding application read rule below still independently requires
    // both a live team grant and an active assignment.
    can(["read", "update"], "ReviewAssignment", {
      teamId: { $in: reviews },
      reviewerId: user.id,
      applicationId: { $in: [...user.assignedApplicationIds] },
    });

    /*
     * **Standing is not content.** Both conditions, not either.
     *
     * A team-scoped reviewer grant says this person reviews for this
     * committee. It does not say which applications, and without an
     * assignment the answer is none — not a filtered list, not an anonymized
     * one. This is the row of section 2's table that gets implemented wrongly.
     *
     * The team condition is kept alongside the assignment condition on
     * purpose: assignment ids are per caller rather than per team, so a stale
     * or mistaken assignment row would otherwise reach across committees.
     */
    can("read", "Application", {
      teamId: { $in: reviews },
      id: { $in: [...user.assignedApplicationIds] },
    });
    can("read", "File", {
      teamId: { $in: reviews },
      applicationId: { $in: [...user.assignedApplicationIds] },
    });

    // Their own review, which they may always read and write — a draft is
    // theirs before it is anybody's.
    can(["read", "create", "update"], "Review", {
      teamId: { $in: reviews },
      reviewerId: user.id,
    });
  }

  /*
   * A candidate profile, through an application the caller can read.
   *
   * The one scoped subject ADR 0006 cannot reach: a profile is a person's
   * whole participation in a cycle and spans every committee they applied
   * to, so there is no single `team_id` to carry on it. Labrador's director
   * reads the profile of somebody who applied to Labrador — and must learn
   * nothing about somebody who applied only to Design.
   *
   * So the set is resolved per request, like `unblindedApplicationIds`, and
   * resolved **from the compiled `Application` rule** rather than from a
   * second statement of who reads which applications. Whatever widens or
   * narrows application visibility moves this set with it. ADR 0007.
   *
   * Gated on the roles that read applications at all, so that a resolver bug
   * cannot widen the narrowest grants — a question editor, a developer, or the
   * bootstrap admin — on the strength of a set alone.
   */
  if (directs.length > 0 || reviews.length > 0 || holdsOffice) {
    can("read", "CandidateProfile", { id: { $in: [...user.visibleCandidateProfileIds] } });
  }

  return build({ conditionsMatcher: requirePresentFields });
}
