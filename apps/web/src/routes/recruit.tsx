import { createFileRoute, Link } from "@tanstack/react-router";

import { CommitteeCard } from "@/components/recruit/CommitteeCard.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useIdentityProvider } from "@/hooks/useIdentityProvider";
import { $api } from "@/lib/apiClient";
import { formatDeadline } from "@/lib/formatDate.ts";
import { absenceIsNormal } from "@/lib/queryClient";

export const Route = createFileRoute("/recruit")({
  component: RecruitPage,
});

/**
 * The public recruitment landing page.
 *
 * Renders from `/v1/cycles/current` and `/v1/openings` and nothing else. Both
 * are unauthenticated, and both deliberately carry only what a poster on a
 * wall could say — no applicant data and no counts. A signed-in applicant is
 * not redirected away: this is also the page somebody shares, and arriving at
 * a dashboard instead of the committee you were sent a link about is worse
 * than a second click.
 */
function RecruitPage() {
  const { configured, passwordSignInEnabled, isPending } = useIdentityProvider();
  const cycle = $api.useQuery("get", "/cycles/current", {}, absenceIsNormal);
  const openings = $api.useQuery("get", "/openings", {});

  if (isPending || cycle.isPending || openings.isPending) {
    return (
      <div className="mx-auto w-full max-w-[1400px] px-6 py-10">
        <Skeleton className="h-9 w-80" />
        <Skeleton className="mt-4 h-20 w-full max-w-[62ch]" />
        <Skeleton className="mt-8 h-40 w-full" />
      </div>
    );
  }

  /*
   * A 404 from the cycle endpoint is an ordinary state, not an error.
   *
   * Between seasons there is no cycle, and the endpoint says so without
   * naming a draft one that may exist. Rendering an error page for that would
   * make a perfectly healthy deployment look broken.
   */
  const current = cycle.data;
  const list = openings.data ?? [];

  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-8 sm:px-6 sm:py-12">
      <header className="relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-6 py-8 text-white shadow-xl shadow-slate-900/10 sm:px-10 sm:py-10">
        <div
          className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-cyan-400/15 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative max-w-[62ch]">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold tracking-wide text-cyan-200">
            <span className="size-2 rounded-full bg-cyan-300" aria-hidden="true" />
            ScottyLabs Recruit
          </p>
          <h1 className="mt-5 text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">
            {current === undefined ? "Applications are not open right now" : current.name}
          </h1>

          {current === undefined ? (
            <p className="mt-3 text-[0.95rem] leading-7 text-slate-300">
              Applications are not open at the moment. ScottyLabs recruits once a semester, so check
              back at the start of term or follow ScottyLabs for the announcement.
            </p>
          ) : (
            <>
              <p className="mt-3 text-[0.95rem] leading-7 text-slate-300">
                {current.description ??
                  "Apply to ScottyLabs committees in one place. Answer the shared questions once, answer each committee's own questions, and track every application from here."}
              </p>
              <p className="mt-4 text-[0.95rem] leading-7 text-slate-200">
                <span className="font-medium">Applications close</span>{" "}
                {formatDeadline(current.closesAt, current.timeZone)}
              </p>
              {current.maxCommitteesPerApplicant === null ? null : (
                <p className="mt-1 text-sm leading-6 text-slate-300">
                  You may apply to up to {current.maxCommitteesPerApplicant} committees this cycle.
                </p>
              )}
            </>
          )}

          <p className="mt-4 text-[0.95rem] leading-7 text-slate-300">
            ScottyLabs members review your application. Applicants are not evaluated by any model.
          </p>

          <Link
            to="/signin"
            search={{ redirect: "/app/dashboard" }}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-cyan-300 px-5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200"
          >
            {configured || passwordSignInEnabled
              ? "Sign in to apply"
              : "Why is sign-in unavailable?"}
          </Link>
        </div>
      </header>

      <section aria-labelledby="committees" className="mt-12 sm:mt-14">
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">
              Explore the teams
            </p>
            <h2 id="committees" className="mt-1 text-xl font-semibold tracking-tight">
              Committees
            </h2>
          </div>
          <span className="hidden text-sm text-muted-foreground sm:inline">
            Find a team that fits your interests
          </span>
        </div>
        {list.length === 0 ? (
          <p className="mt-3 max-w-[62ch] text-[0.95rem] leading-7 text-muted-foreground">
            No committees are recruiting at the moment. When a committee opens, it will appear here
            with its deadline.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((opening) => (
              <CommitteeCard
                key={opening.openingId}
                teamSlug={opening.teamSlug}
                teamName={opening.teamName}
                description={opening.description}
                accepting={opening.accepting}
                opensAt={opening.opensAt}
                closesAt={opening.closesAt}
                timeZone={current?.timeZone ?? "America/New_York"}
                applyTo="/signin"
              />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="how-to-apply" className="mt-14 max-w-[62ch]">
        <h2 id="how-to-apply" className="text-lg font-semibold">
          How to apply
        </h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-[0.95rem] leading-7 text-muted-foreground">
          <li>Sign in with your Andrew ID. Every CMU student has one; there is no signup.</li>
          <li>
            Answer the shared questions once. They are the same for every committee, so you write
            them a single time.
          </li>
          <li>Pick the committees you want to apply to and answer each one&rsquo;s questions.</li>
          <li>
            Review everything on one page and submit. Nothing is sent to a committee until you
            submit, and your drafts save as you type.
          </li>
        </ol>
      </section>

      <section aria-labelledby="faq" className="mt-14 max-w-[62ch]">
        <h2 id="faq" className="text-lg font-semibold">
          Questions
        </h2>
        <dl className="mt-3 space-y-5">
          <div>
            <dt className="text-sm font-medium">Can I apply to more than one committee?</dt>
            <dd className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
              Yes.{" "}
              {current?.maxCommitteesPerApplicant == null
                ? "Apply to as many as you are genuinely interested in."
                : `This cycle allows up to ${current.maxCommitteesPerApplicant}.`}{" "}
              The shared questions are answered once and reused.
            </dd>
          </div>
          <div>
            <dt className="text-sm font-medium">Can I edit my application after submitting?</dt>
            <dd className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
              No. Submitting is final, which is why there is a review page first. You can withdraw
              an application you no longer want considered.
            </dd>
          </div>
          <div>
            <dt className="text-sm font-medium">Who reads my application?</dt>
            <dd className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
              Reviewers on the committees you applied to, and ScottyLabs administrators. A committee
              cannot see an application you did not send it, and no model reads it.
            </dd>
          </div>
          <div>
            <dt className="text-sm font-medium">What if I miss the deadline?</dt>
            <dd className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
              The deadline is enforced by the server, not by your browser, so a draft left
              unsubmitted stays a draft. Contact ScottyLabs if something went wrong.
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
