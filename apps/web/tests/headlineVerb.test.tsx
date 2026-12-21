/**
 * The rotating first word of the landing headline.
 *
 * The test DOM does not animate, so `matchMedia` and the Web Animations API are
 * stood in for here. What matters is when the word changes and who is told about it.
 */
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HeadlineVerb } from "@/components/recruit/HeadlineVerb.tsx";

let still = false;
const animate = vi.fn();

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function shown() {
  return document.querySelector(".headline-verb > :first-child")?.textContent;
}

beforeEach(() => {
  vi.useFakeTimers();
  still = false;
  vi.stubGlobal("matchMedia", () => ({ matches: still }));
  animate.mockClear();
  Element.prototype.animate = animate;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the rotating headline word", () => {
  it("shows one verb per committee and comes back to the first", () => {
    render(<HeadlineVerb />);

    const seen = [shown()];
    for (let i = 0; i < 7; i++) {
      wait(5000);
      seen.push(shown());
    }

    expect(new Set(seen).size).toBe(7);
    expect(seen[0]).toBe("Build");
    expect(seen[7]).toBe("Build");
  });

  it("stays still for somebody who asked for less motion", () => {
    still = true;
    render(<HeadlineVerb />);

    wait(50_000);

    expect(shown()).toBe("Build");
    expect(animate).not.toHaveBeenCalled();
  });

  it("reads as one steady word to a screen reader", () => {
    render(<HeadlineVerb />);
    wait(5000);

    expect(screen.getByText("Build", { selector: ".sr-only" })).toBeDefined();
    expect(document.querySelector(".headline-verb")?.getAttribute("aria-hidden")).toBe("true");
  });
});
