import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";

import { CommitteeCard } from "@/components/recruit/CommitteeCard.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useIdentityProvider } from "@/hooks/useIdentityProvider";
import { $api } from "@/lib/apiClient";
import { useSession } from "@/lib/authClient";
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
  const { data: session } = useSession();
  const { configured, passwordSignInEnabled, isPending } = useIdentityProvider();
  const cycle = $api.useQuery("get", "/cycles/current", {}, absenceIsNormal);
  const openings = $api.useQuery("get", "/openings", {});

  if (isPending || cycle.isPending || openings.isPending) {
    return (
      <div className="mx-auto w-full max-w-[1400px] px-6 py-10">
        <Skeleton className="h-9 w-full max-w-80" />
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
    <div className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-8 sm:py-8">
      <header className="workbench">
        <div className="relative max-w-[31rem]">
          <p className="mb-4 font-mono text-xs tracking-widest text-amber-100 uppercase">
            ScottyLabs &nbsp;/&nbsp; Carnegie Mellon University
          </p>
          <h1 className="font-serif text-[clamp(2.6rem,5vw,4.6rem)] leading-[1.02] font-medium tracking-[-0.045em] text-balance wrap-anywhere">
            {current === undefined ? "Applications are not open right now" : current.name}
          </h1>

          {current === undefined ? (
            <p className="mt-3 text-[0.95rem] leading-7 text-stone-100">
              Check back at the start of the semester. In the meantime, explore what CMU students
              build together at ScottyLabs.
            </p>
          ) : (
            <>
              <p className="mt-3 text-[0.95rem] leading-7 text-stone-100">
                {current.description ??
                  "Apply to ScottyLabs committees in one place. Answer the shared questions once, answer each committee's own questions, and track every application from here."}
              </p>
              <p className="mt-4 text-[0.95rem] leading-7 text-stone-100">
                <span className="font-medium">Applications close</span>{" "}
                {formatDeadline(current.closesAt, current.timeZone)}
              </p>
              {current.maxCommitteesPerApplicant === null ? null : (
                <p className="mt-1 text-sm leading-6 text-stone-100">
                  You may apply to up to {current.maxCommitteesPerApplicant} committees this cycle.
                </p>
              )}
            </>
          )}

          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-4">
            {session?.user ? (
              <Link to="/app/dashboard" className="recruit-action">
                My dashboard
              </Link>
            ) : (
              <Link
                to="/signin"
                search={{ redirect: "/app/dashboard" }}
                className={
                  configured || passwordSignInEnabled
                    ? "recruit-action"
                    : "text-sm underline underline-offset-4"
                }
              >
                {configured || passwordSignInEnabled
                  ? "Sign in to apply"
                  : "Why is sign-in unavailable?"}
              </Link>
            )}
            {current === undefined ? (
              <a href="https://scottylabs.org/" className="recruit-action -order-1">
                Explore ScottyLabs <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>
      </header>

      <section aria-labelledby="committees" className="mt-12 sm:mt-14">
        <h2 id="committees" className="mb-5 font-serif text-4xl tracking-tight">
          Committees
        </h2>
        {list.length === 0 ? (
          <div className="grid gap-4 border-y border-stone-300 py-6 md:grid-cols-2 md:gap-12">
            <p className="leading-7">
              No committees are recruiting at the moment. Openings and deadlines will appear here.
            </p>
            <p className="text-sm leading-6 text-muted-foreground">
              Our teams build tools for campus life, from planning your semester with{" "}
              <a
                className="font-semibold text-primary-strong underline underline-offset-4"
                href="https://www.cmucourses.com/"
              >
                CMU Courses
              </a>{" "}
              to finding lunch with CMU Eats and getting around with CMU Maps.
            </p>
          </div>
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
                applyTo={session?.user ? "/app/committees" : "/signin"}
              />
            ))}
          </div>
        )}
      </section>

      <div className="my-12 grid gap-10 md:grid-cols-2 md:gap-16">
        <section aria-labelledby="how-to-apply">
          <h2 id="how-to-apply" className="mb-6 font-serif text-3xl tracking-tight">
            How to apply
          </h2>
          <ol className="apply-steps">
            <li>Sign in with your CMU Andrew ID.</li>
            <li>Answer the shared questions once for all your committees.</li>
            <li>
              Pick your committees and complete their questions. Your drafts save as you type.
            </li>
            <li>Review your answers and submit each application.</li>
          </ol>
          <p className="mt-6 text-sm leading-6 text-muted-foreground">
            ScottyLabs members review your application. Applicants are not evaluated by any model.
          </p>
        </section>

        <section aria-labelledby="faq">
          <h2 id="faq" className="mb-6 font-serif text-3xl tracking-tight">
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
                Reviewers on the committees you applied to, and ScottyLabs administrators. A
                committee cannot see an application you did not send it, and no model reads it.
              </dd>
            </div>
            <div>
              <dt className="text-sm font-medium">What if I miss the deadline?</dt>
              <dd className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
                Unsubmitted drafts stay private after the deadline. Contact ScottyLabs if something
                went wrong.
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
