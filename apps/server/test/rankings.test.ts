import { describe, it, expect } from "vitest";

import { type RankRow, rankRows, validateReadTarget } from "../src/services/rankingService.ts";

function row(name: string, scores: number[], preference: number | null = null): RankRow {
  return {
    applicationId: name,
    name,
    preference,
    reads: 0,
    place: null,
    score: null,
    contributions: scores.map((score, index) => ({
      reviewId: name + String(index),
      score,
      version: 1,
      criteria: [],
    })),
  };
}

describe("committee ranking rules", () => {
  it("orders by mean, then evidence, then preference and keeps competition ties", () => {
    const result = rankRows(
      [
        row("unread", [], 1),
        row("few", [80], 1),
        row("tied-b", [75, 85], 2),
        row("top", [90]),
        row("lower", [0, 0, 0]),
        row("tied-a", [80, 80], 2),
        row("no-preference", [80, 80]),
        row("first-choice", [80, 80], 1),
      ],
      2,
    );
    expect(result.rows.map((r) => [r.name, r.place, r.score])).toEqual([
      ["top", 1, 90],
      ["first-choice", 2, 80],
      ["tied-a", 3, 80],
      ["tied-b", 3, 80],
      ["no-preference", 5, 80],
      ["few", 6, 80],
      ["lower", 7, 0],
      ["unread", 8, null],
    ]);
  });

  it("never offsets missing reads on one application with extras on another", () => {
    const rows = [row("extra", [100, 90, 80, 70]), row("one", [10]), row("none", [])];
    expect(rankRows(rows, 2)).toMatchObject({ remainingApplications: 2, remainingReads: 3 });
    expect(rankRows(rows, 0)).toMatchObject({ remainingApplications: 0, remainingReads: 0 });
  });

  it("rounds each mean to the nearest hundredth before breaking ties", () => {
    const result = rankRows([row("a", [71.14, 71.15]), row("b", [71.15, 71.15])], 3);
    expect(result.rows.map((r) => [r.score, r.place])).toEqual([
      [71.15, 1],
      [71.15, 1],
    ]);
  });

  it("accepts integer endpoints and rejects out-of-range or fractional targets", () => {
    for (const target of [0, 100]) expect(() => validateReadTarget(target)).not.toThrow();
    for (const target of [-1, 101, 0.5, Number.NaN])
      expect(() => validateReadTarget(target)).toThrow();
  });
});
