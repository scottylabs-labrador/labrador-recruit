import { createHash } from "node:crypto";

import { type MatchingPolicy, reviewersIn } from "@recruit/common";

export function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export interface PlanShortfall {
  /** The group whose minimum was missed, or null for ordinary reads. */
  pool: string | null;
  /** Applications affected. */
  applications: number;
  /** Reads missing across them. */
  reads: number;
}

export interface DistributionPlan {
  target: number;
  applications: number;
  unfilled: number;
  shortApplications: number;
  shortfalls: PlanShortfall[];
  loads: { reviewerId: string; existing: number; added: number }[];
  additions: { applicationId: string; reviewerId: string }[];
}

/** How many combinations to try for one application before settling. */
const SEARCH_LIMIT = 300;

/**
 * Who reads what. A pure function, with ties broken by the seed, so a preview
 * can be reproduced exactly when it is confirmed.
 *
 * An application is `{ applicationId, applicantId }` and must stay that way.
 * Product rule 1 forbids matching on anything an applicant wrote, chose or
 * scored, and this signature is where that would have to show up. See ADR 0012.
 *
 * A rule is never relaxed to fill a read. What could not be filled is reported.
 */
export function planDistribution(
  seed: string,
  target: number,
  policy: MatchingPolicy,
  applications: { applicationId: string; applicantId: string }[],
  existing: { applicationId: string; reviewerId: string; status: string }[],
): DistributionPlan {
  const loads = reviewersIn(policy).map((reviewerId) => ({ reviewerId, existing: 0, added: 0 }));
  const reviewers = new Map(loads.map((r) => [r.reviewerId, r]));
  const cap = policy.maxPerReviewer ?? Number.POSITIVE_INFINITY;
  const members = new Map(policy.pools.map((pool) => [pool.label, new Set(pool.reviewerIds)]));
  const rules = policy.atLeastFrom.map((rule) => ({
    ...rule,
    members: members.get(rule.pool) ?? new Set<string>(),
  }));
  const apart = new Map<string, Set<string>>();
  for (const [a, b] of policy.keepApart) {
    if (a === undefined || b === undefined) continue;
    apart.set(a, (apart.get(a) ?? new Set()).add(b));
    apart.set(b, (apart.get(b) ?? new Set()).add(a));
  }

  const remaining = new Map(
    applications.map((a) => [
      a.applicationId,
      {
        applicationId: a.applicationId,
        blocked: new Set([a.applicantId]),
        readers: [] as string[],
        needed: target,
        tie: digest([seed, a.applicationId]),
      },
    ]),
  );
  for (const row of existing) {
    if (row.status === "cancelled") continue;
    const app = remaining.get(row.applicationId);
    app?.blocked.add(row.reviewerId);
    if (row.status === "conflicted") continue;
    if (app) {
      app.needed--;
      app.readers.push(row.reviewerId);
    }
    const reviewer = reviewers.get(row.reviewerId);
    if (reviewer) reviewer.existing++;
  }

  const additions: DistributionPlan["additions"] = [];
  const missed = new Map<string | null, { applications: number; reads: number }>();
  let unfilled = 0;
  let shortApplications = 0;

  function miss(pool: string | null, reads: number) {
    const entry = missed.get(pool) ?? { applications: 0, reads: 0 };
    entry.applications++;
    entry.reads += reads;
    missed.set(pool, entry);
  }

  /** The readers to add to one application, given what everybody already has. */
  function choose(
    app: { applicationId: string; readers: string[]; needed: number },
    ids: string[],
  ) {
    let best: string[] = [];
    let steps = 0;
    const clashes = (id: string, others: string[]) => {
      const kept = apart.get(id);
      return kept !== undefined && others.some((other) => kept.has(other));
    };

    // `from` stops the ordinary reads trying the same set in another order.
    function walk(
      picks: string[],
      gaveUp: ReadonlySet<string>,
      held: number,
      from: number,
    ): boolean {
      if (picks.length > best.length) best = picks;
      if (picks.length + held >= app.needed) return true;
      if (++steps > SEARCH_LIMIT) return true;
      const reading = [...app.readers, ...picks];
      const rule = rules.find(
        (r) => !gaveUp.has(r.pool) && reading.filter((id) => r.members.has(id)).length < r.count,
      );
      let tried = false;
      for (let i = rule ? 0 : from; i < ids.length; i++) {
        const id = ids[i]!;
        if (picks.includes(id) || clashes(id, reading)) continue;
        if (rule && !rule.members.has(id)) continue;
        tried = true;
        if (walk([...picks, id], gaveUp, held, rule ? from : i + 1)) return true;
      }
      if (!rule || tried) return false;
      // Nobody left in the group. Hold its reads open instead of giving them away.
      const have = reading.filter((id) => rule.members.has(id)).length;
      return walk(picks, new Set([...gaveUp, rule.pool]), held + rule.count - have, from);
    }

    walk([], new Set(), 0, 0);
    return best;
  }

  const queue = [...remaining.values()].map((a) => ({
    ...a,
    eligible: loads.filter((r) => !a.blocked.has(r.reviewerId)),
  }));
  // Applications with the fewest available reviewers take priority.
  queue.sort((a, b) => a.eligible.length - b.eligible.length || a.tie.localeCompare(b.tie));

  for (const app of queue) {
    let picks: string[] = [];
    if (app.needed > 0) {
      const ordered = app.eligible
        .filter((r) => r.existing + r.added < cap)
        .map((r) => ({
          id: r.reviewerId,
          load: r.existing + r.added,
          tie: digest([seed, app.applicationId, r.reviewerId]),
        }))
        .sort((a, b) => a.load - b.load || a.tie.localeCompare(b.tie))
        .map((r) => r.id);
      picks = choose(app, ordered);
      for (const reviewerId of picks) {
        reviewers.get(reviewerId)!.added++;
        additions.push({ applicationId: app.applicationId, reviewerId });
      }
    }

    const short = Math.max(0, app.needed) - picks.length;
    let fromRules = 0;
    if (target > 0)
      for (const rule of rules) {
        const have = [...app.readers, ...picks].filter((id) => rule.members.has(id)).length;
        if (have < rule.count) {
          miss(rule.pool, rule.count - have);
          fromRules += rule.count - have;
        }
      }
    if (short > 0) {
      shortApplications++;
      unfilled += short;
      if (short > fromRules) miss(null, short - fromRules);
    }
  }

  return {
    target,
    applications: applications.length,
    loads,
    unfilled,
    shortApplications,
    shortfalls: [...missed].map(([pool, entry]) => ({ pool, ...entry })),
    additions,
  };
}
