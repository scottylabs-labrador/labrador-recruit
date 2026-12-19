import { Badge } from "@/components/ui/badge.tsx";
import { formatDeadlineDate } from "@/lib/formatDate.ts";

export interface CommitteeCardProps {
  teamSlug: string;
  teamName: string;
  description: string | null;
  accepting: boolean;
  opensAt: string | null;
  closesAt: string | null;
  /** The cycle's zone, so a date on this card means what the director meant. */
  timeZone: string;
}

/**
 * One committee on the public landing page.
 *
 * An `article` with an accessible name, so a screen reader user can move
 * between committees by landmark instead of reading the whole page, and so the
 * tests can address one card rather than matching text across all of them.
 *
 */
export function CommitteeCard(props: CommitteeCardProps) {
  const headingId = `committee-${props.teamSlug}`;
  const opensOn = formatDeadlineDate(props.opensAt, props.timeZone);
  const closesOn = formatDeadlineDate(props.closesAt, props.timeZone);

  return (
    <article
      aria-labelledby={headingId}
      data-committee={props.teamSlug}
      className="group flex flex-col overflow-hidden rounded-lg border border-stone-300 bg-white p-6 transition-colors hover:border-primary focus-within:border-primary"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3
          id={headingId}
          className="text-xl font-semibold tracking-tight text-stone-950 wrap-anywhere"
        >
          {props.teamName}
        </h3>
        {props.accepting ? (
          <Badge variant="success">Accepting applications</Badge>
        ) : (
          <Badge variant="muted">Not yet open</Badge>
        )}
      </div>

      {props.description === null ? null : (
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{props.description}</p>
      )}

      <div className="mt-4 flex-1" />

      {props.accepting ? (
        <>
          {closesOn === "" ? null : (
            <p className="text-sm text-muted-foreground">Closes {closesOn}</p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {opensOn === ""
            ? "Opening date to be announced."
            : `Applications open ${opensOn}. Check back then.`}
        </p>
      )}
    </article>
  );
}
