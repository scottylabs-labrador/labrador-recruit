import { ArrowUpRight } from "lucide-react";

/**
 * Where to send somebody who does not know what a committee does.
 *
 * Opens in a new tab: the committee chooser can hold an order of preference
 * that has not been saved, and leaving the page would drop it.
 */
export function BrochureLink({ children }: { children: string }) {
  return (
    <a
      href="https://brochure.scottylabs.org/"
      target="_blank"
      rel="noreferrer"
      className="font-semibold text-primary-strong underline underline-offset-4"
    >
      {children}
      <ArrowUpRight className="ml-0.5 inline size-4" aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
