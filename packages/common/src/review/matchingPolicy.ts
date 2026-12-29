/**
 * How one committee matches reviewers to applications. See ADR 0012.
 *
 * It says who reads and how much, never anything about an applicant. Adding a
 * field that depends on what an applicant wrote, chose or scored is forbidden
 * by product rule 1, not merely undecided.
 */
export interface MatchingPolicy {
  /** Named groups of reviewers. Everybody in any group can be given work. */
  pools: ReviewerPool[];
  /** Every application gets at least this many readers from the named group. */
  atLeastFrom: PoolMinimum[];
  /** Pairs of Andrew IDs that never read the same application. */
  keepApart: string[][];
  /** The most applications one reviewer reads, counting work they already have. */
  maxPerReviewer: number | null;
  /** When reviewers are asked to finish, as an ISO instant. Shown, not enforced. */
  dueAt: string | null;
}

export interface ReviewerPool {
  label: string;
  reviewerIds: string[];
}

export interface PoolMinimum {
  pool: string;
  count: number;
}

export const NO_MATCHING_POLICY: MatchingPolicy = {
  pools: [],
  atLeastFrom: [],
  keepApart: [],
  maxPerReviewer: null,
  dueAt: null,
};

const MAX_POOLS = 10;
const MAX_REVIEWERS = 200;
const MAX_PAIRS = 100;
const MAX_LABEL = 40;

const cleanId = (id: string) => id.trim().toLowerCase();
const sameLabel = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Trims, lowercases and removes repeats, so two spellings of one rule store alike. */
export function normalizeMatchingPolicy(policy: MatchingPolicy): MatchingPolicy {
  const pairs = policy.keepApart.map((pair) => pair.map(cleanId).sort());
  return {
    pools: policy.pools.map((pool) => ({
      label: pool.label.trim(),
      reviewerIds: [...new Set(pool.reviewerIds.map(cleanId).filter((id) => id !== ""))].sort(),
    })),
    atLeastFrom: policy.atLeastFrom.map((rule) => ({ pool: rule.pool.trim(), count: rule.count })),
    keepApart: pairs.filter(
      (pair, i) => pairs.findIndex((other) => other.join(" ") === pair.join(" ")) === i,
    ),
    maxPerReviewer: policy.maxPerReviewer,
    dueAt: policy.dueAt,
  };
}

/** Everybody who can be given work, once each. */
export function reviewersIn(policy: MatchingPolicy): string[] {
  return [...new Set(policy.pools.flatMap((pool) => pool.reviewerIds))].sort();
}

/**
 * What is wrong with a normalized policy, in words a director can act on.
 *
 * Every problem, not just the first. `reads` is the committee's target per
 * application and `deadline` the cycle's review deadline.
 */
export function matchingPolicyProblems(
  policy: MatchingPolicy,
  { reads, deadline, now }: { reads: number; deadline: Date | null; now: Date },
): string[] {
  const problems: string[] = [];
  const { pools, atLeastFrom, keepApart, maxPerReviewer, dueAt } = policy;
  const everyone = new Set(reviewersIn(policy));

  if (pools.length > MAX_POOLS) problems.push(`Use at most ${MAX_POOLS} groups.`);
  if (everyone.size > MAX_REVIEWERS) problems.push(`Use at most ${MAX_REVIEWERS} reviewers.`);
  pools.forEach((pool, i) => {
    if (pool.label === "") problems.push("Give every group a name.");
    else if (pool.label.length > MAX_LABEL)
      problems.push(`Keep group names to ${MAX_LABEL} characters or fewer.`);
    else if (pools.findIndex((other) => sameLabel(other.label, pool.label)) !== i)
      problems.push(`Two groups are called ${pool.label}. Rename one.`);
    const bad = pool.reviewerIds.find((id) => id.length > 100 || /\s/.test(id));
    if (bad !== undefined) problems.push(`${bad} is not an Andrew ID.`);
  });

  let required = 0;
  atLeastFrom.forEach((rule, i) => {
    const pool = pools.find((candidate) => candidate.label === rule.pool);
    if (!pool) problems.push(`There is no group called ${rule.pool}.`);
    else if (atLeastFrom.findIndex((other) => other.pool === rule.pool) !== i)
      problems.push(`${rule.pool} has two minimums. Keep one.`);
    else if (!Number.isInteger(rule.count) || rule.count < 1)
      problems.push(`Choose a whole number of readers from ${rule.pool}, 1 or more.`);
    else if (rule.count > pool.reviewerIds.length)
      problems.push(
        `${rule.pool} has ${pool.reviewerIds.length} reviewers, but every application needs ${rule.count} of them.`,
      );
    else required += rule.count;
  });
  if (required > reads)
    problems.push(
      `The groups ask for ${required} readers on each application, but each one gets ${reads}. Raise the reads or lower a group's minimum.`,
    );

  if (keepApart.length > MAX_PAIRS) problems.push(`Keep apart at most ${MAX_PAIRS} pairs.`);
  for (const [a, b, ...rest] of keepApart) {
    if (a === undefined || b === undefined || rest.length > 0 || a === b)
      problems.push("Choose two different reviewers to keep apart.");
    else
      for (const id of [a, b])
        if (!everyone.has(id))
          problems.push(`${id} is in a pair to keep apart, but is not in any group.`);
  }

  if (maxPerReviewer !== null && (!Number.isInteger(maxPerReviewer) || maxPerReviewer < 1))
    problems.push("The most applications per reviewer must be a whole number, 1 or more.");

  if (dueAt !== null) {
    const due = new Date(dueAt);
    if (Number.isNaN(due.getTime())) problems.push("Choose a valid finish-by date.");
    else if (due <= now) problems.push("Choose a finish-by date in the future.");
    else if (deadline !== null && due > deadline)
      problems.push("The finish-by date must be on or before the cycle's review deadline.");
  }
  return [...new Set(problems)];
}
