import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** What each committee does, one verb apiece. Two that look alike are never neighbours. */
const VERBS = [
  "Build", // Tech
  "Design", // Design
  "Found", // Foundry
  "Host", // Events
  "Launch", // Labrador
  "Grow", // Outreach
  "Fund", // Finance
];
const HOLD_MS = 5000;
const GLIDE = { duration: 900, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
/** Each letter starts this long after the one before it, so the word rolls instead of jumping. */
const STAGGER_MS = 40;

function prefersStill() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function Letters({ word, className }: { word: string; className?: string | undefined }) {
  return (
    <span className={className}>
      {word.split("").map((letter, index) => (
        <span key={index} style={{ animationDelay: `${index * STAGGER_MS}ms` }}>
          {letter}
        </span>
      ))}
    </span>
  );
}

/**
 * The first word of "Build with ScottyLabs", taking turns through the committees.
 *
 * Decoration, so a screen reader hears one steady "Build" rather than a headline
 * that keeps changing. The preference for less motion is read at every turn, so
 * switching it on stops the word where it is.
 */
export function HeadlineVerb() {
  const [turn, setTurn] = useState(0);
  const box = useRef<HTMLSpanElement>(null);
  const widthBefore = useRef(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (prefersStill()) return;
      widthBefore.current = box.current?.offsetWidth ?? 0;
      setTurn((current) => current + 1);
    }, HOLD_MS);
    return () => window.clearInterval(timer);
  }, []);

  // The words differ in length. Easing the width slides "with" along instead of jumping it.
  useLayoutEffect(() => {
    if (turn === 0 || !box.current) return;
    box.current.animate(
      [{ width: `${widthBefore.current}px` }, { width: `${box.current.offsetWidth}px` }],
      GLIDE,
    );
  }, [turn]);

  return (
    <>
      <span className="sr-only">{VERBS[0]}</span>
      <span ref={box} aria-hidden="true" className="headline-verb">
        <Letters
          key={turn}
          word={VERBS[turn % VERBS.length]!}
          className={turn === 0 ? undefined : "verb-in"}
        />
        {turn === 0 ? null : (
          <Letters key={turn - 1} word={VERBS[(turn - 1) % VERBS.length]!} className="verb-out" />
        )}
      </span>
    </>
  );
}
