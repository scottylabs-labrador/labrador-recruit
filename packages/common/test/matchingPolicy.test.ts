import { describe, expect, it } from "vitest";

import {
  type MatchingPolicy,
  matchingPolicyProblems,
  NO_MATCHING_POLICY,
  normalizeMatchingPolicy,
  reviewersIn,
} from "../src/review/matchingPolicy.ts";

const now = new Date("2027-01-10T12:00:00Z");
const deadline = new Date("2027-01-20T12:00:00Z");

const policy = (changes: Partial<MatchingPolicy> = {}): MatchingPolicy => ({
  ...NO_MATCHING_POLICY,
  pools: [
    { label: "Returning", reviewerIds: ["ana", "ben"] },
    { label: "New", reviewerIds: ["cam", "dee"] },
  ],
  ...changes,
});
const problems = (changes: Partial<MatchingPolicy>, reads = 2) =>
  matchingPolicyProblems(policy(changes), { reads, deadline, now });

describe("matching policy", () => {
  it("accepts a full policy and an empty one", () => {
    expect(
      problems({
        atLeastFrom: [{ pool: "Returning", count: 1 }],
        keepApart: [["ana", "cam"]],
        maxPerReviewer: 5,
        dueAt: "2027-01-20T12:00:00Z",
      }),
    ).toEqual([]);
    expect(matchingPolicyProblems(NO_MATCHING_POLICY, { reads: 0, deadline: null, now })).toEqual(
      [],
    );
  });

  it("cleans ids, labels and repeated pairs", () => {
    const clean = normalizeMatchingPolicy(
      policy({
        pools: [{ label: "  Returning ", reviewerIds: [" Ben", "ANA", "ana", ""] }],
        keepApart: [
          ["ben", "ANA"],
          ["ana", "ben"],
        ],
      }),
    );
    expect(clean.pools).toEqual([{ label: "Returning", reviewerIds: ["ana", "ben"] }]);
    expect(clean.keepApart).toEqual([["ana", "ben"]]);
    expect(reviewersIn(clean)).toEqual(["ana", "ben"]);
  });

  it.each<[string, Partial<MatchingPolicy>, RegExp]>([
    ["an unnamed group", { pools: [{ label: "", reviewerIds: ["ana"] }] }, /every group a name/],
    [
      "two groups with one name",
      {
        pools: [
          { label: "New", reviewerIds: ["ana"] },
          { label: "new", reviewerIds: ["ben"] },
        ],
      },
      /Two groups are called/,
    ],
    ["an id with a space", { pools: [{ label: "A", reviewerIds: ["a b"] }] }, /not an Andrew ID/],
    ["a minimum for no group", { atLeastFrom: [{ pool: "Old", count: 1 }] }, /no group called Old/],
    [
      "a minimum above the group's size",
      { atLeastFrom: [{ pool: "New", count: 3 }] },
      /New has 2 reviewers/,
    ],
    [
      "minimums above the reads",
      {
        atLeastFrom: [
          { pool: "New", count: 1 },
          { pool: "Returning", count: 2 },
        ],
      },
      /ask for 3 readers on each application, but each one gets 2/,
    ],
    ["a pair of one person", { keepApart: [["ana", "ana"]] }, /two different reviewers/],
    ["a pair of three people", { keepApart: [["ana", "ben", "cam"]] }, /two different reviewers/],
    ["a pair with a stranger", { keepApart: [["ana", "zed"]] }, /zed is in a pair/],
    ["a cap of zero", { maxPerReviewer: 0 }, /whole number, 1 or more/],
    ["a finish date after the deadline", { dueAt: "2027-01-21T00:00:00Z" }, /review deadline/],
    ["a finish date in the past", { dueAt: "2027-01-01T00:00:00Z" }, /in the future/],
    ["a finish date that is not a date", { dueAt: "soon" }, /valid finish-by date/],
  ])("refuses %s", (_name, changes, message) => {
    expect(problems(changes).join(" ")).toMatch(message);
  });
});
