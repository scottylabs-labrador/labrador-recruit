import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";

import { BrochureLink } from "@/components/recruit/BrochureLink.tsx";
import { CommitteeCard } from "@/components/recruit/CommitteeCard.tsx";
import { HeadlineVerb } from "@/components/recruit/HeadlineVerb.tsx";
import { RecruitArt } from "@/components/recruit/RecruitArt.tsx";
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
      <header className="campus-hero">
        <div className="max-w-[35rem] py-4">
          <p className="mb-4 font-mono text-xs tracking-widest text-primary uppercase">
            ScottyLabs / Carnegie Mellon University
          </p>
          <div className="join-title">
            <HeadlineVerb /> with <span className="brand">ScottyLabs</span>
          </div>
          <h1 className="font-serif text-[clamp(2.6rem,5vw,4.6rem)] leading-[1.02] font-medium tracking-[-0.045em] text-balance wrap-anywhere">
            {current === undefined ? "Applications aren’t open right now" : current.name}
          </h1>

          {current === undefined ? (
            <p className="mt-3 text-[0.95rem] leading-7 text-muted-foreground">
              Check back at the start of the semester. Until then, have a look at what people here
              are building.
            </p>
          ) : (
            <>
              <p className="mt-3 text-[0.95rem] leading-7 text-muted-foreground">
                {current.description ??
                  "Answer a few shared questions, pick the committees you like, and tell each one why."}
              </p>
              <p className="mt-4 text-[0.95rem] leading-7 text-muted-foreground">
                {list.length > 0 && list.every((opening) => opening.closed) ? (
                  <span className="font-medium">Applications have closed.</span>
                ) : (
                  <>
                    <span className="font-medium">Applications close</span>{" "}
                    {formatDeadline(current.closesAt, current.timeZone)}
                  </>
                )}
              </p>
              {current.maxCommitteesPerApplicant === null ? null : (
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  You can apply to up to {current.maxCommitteesPerApplicant} committees this cycle.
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
                {configured || passwordSignInEnabled ? "Sign in to apply" : "Why can’t I sign in?"}
              </Link>
            )}
            {current === undefined ? (
              <a href="https://scottylabs.org/" className="explore-link">
                Explore ScottyLabs <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>
        <img src="/scotty-hero.svg" width="1268" height="790" alt="" fetchPriority="high" />
      </header>

      <section aria-labelledby="committees" className="mt-12 border-y py-10 sm:mt-14">
        <div className={list.length <= 1 ? "committee-scene" : undefined}>
          <div>
            <h2 id="committees" className="mb-5 font-serif text-4xl tracking-tight">
              Committees
            </h2>
            {list.length === 0 ? null : (
              <p className="mb-6 max-w-[62ch] leading-7 text-muted-foreground">
                Not sure what a committee does?{" "}
                <BrochureLink>Our brochure introduces each one</BrochureLink>.
              </p>
            )}
            {list.length === 0 ? (
              <div className="grid gap-3">
                <p className="leading-7">
                  No committees are recruiting right now. When one opens, you’ll find it here with
                  its deadline.
                </p>
                <p className="text-sm leading-6 text-muted-foreground">
                  You might already use what we make. Plan your semester with{" "}
                  <a
                    className="font-semibold text-primary-strong underline underline-offset-4"
                    href="https://www.cmucourses.com/"
                  >
                    CMU Courses
                  </a>
                  , find lunch with CMU Eats, or get around with CMU Maps. To see who’s behind it
                  all, <BrochureLink>read the committee brochure</BrochureLink>.
                </p>
              </div>
            ) : (
              <div className="committee-grid grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((opening) => (
                  <CommitteeCard
                    key={opening.openingId}
                    teamSlug={opening.teamSlug}
                    teamName={opening.teamName}
                    description={opening.description}
                    accepting={opening.accepting}
                    closed={opening.closed}
                    opensAt={opening.opensAt}
                    closesAt={opening.closesAt}
                    timeZone={current?.timeZone ?? "America/New_York"}
                  />
                ))}
              </div>
            )}
          </div>
          <div className="makers-art">
            <RecruitArt scene="committees" className="mx-auto w-full max-w-60" />
          </div>
        </div>
      </section>

      <div className="my-16 grid gap-16">
        <section aria-labelledby="how-to-apply">
          <h2 id="how-to-apply" className="mb-6 font-serif text-3xl tracking-tight">
            How to apply
          </h2>
          <ol className="apply-steps">
            <li>
              <strong>01 / Sign in</strong>All you need is your Andrew ID.
            </li>
            <li>
              <strong>02 / Shared questions</strong>You answer these once, and every committee you
              pick gets them. Your draft saves as you type.
            </li>
            <li>
              <strong>03 / Choose committees</strong>
              Pick the ones you’re curious about and answer the questions they ask.
            </li>
            <li>
              <strong>04 / Submit</strong>Read it all over, then send everything together.
            </li>
          </ol>
          <p className="mt-6 text-sm leading-6 text-muted-foreground">
            People at ScottyLabs read your application. Applicants are not evaluated by any model.
          </p>
        </section>

        <section aria-labelledby="faq" className="faq-scene">
          <div>
            <h2 id="faq" className="mb-6 font-serif text-3xl tracking-tight">
              Questions
            </h2>
            <RecruitArt scene="welcome" className="mail-art" />
          </div>
          <div className="answers">
            <details>
              <summary>What does each committee do?</summary>
              <p className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
                <BrochureLink>Our brochure</BrochureLink> introduces all of them and what they’ve
                been working on.
              </p>
            </details>
            <details>
              <summary>Can I apply to more than one committee?</summary>
              <p className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
                {current == null
                  ? "It depends on the cycle. If there’s a limit, you’ll see it here once applications open."
                  : current.maxCommitteesPerApplicant === null
                    ? "Yes, apply to as many as you like."
                    : current.maxCommitteesPerApplicant === 1
                      ? "Not this time. You can apply to one committee."
                      : `Yes, up to ${current.maxCommitteesPerApplicant}.`}{" "}
                You only answer the shared questions once.
              </p>
            </details>
            <details>
              <summary>Can I edit my application after submitting?</summary>
              <p className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
                Yes, until the deadline, or until a committee starts reviewing it if that’s sooner.
                Open “History” to edit it. You can withdraw from your dashboard.
              </p>
            </details>
            <details>
              <summary>Who reads my application?</summary>
              <p className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
                The directors of the committees you apply to, the reviewers they assign, and the
                Director of ScottyLabs. Some reviewers read for more than one committee. If a
                committee accepts you, the directors of the others you applied to can see that too.
                If something breaks, the Director can let a developer see one committee’s
                applications for up to three days, and we keep a record of it. Drafts stay private.
              </p>
            </details>
            <details>
              <summary>What if I miss the deadline?</summary>
              <p className="mt-1 text-[0.95rem] leading-7 text-muted-foreground">
                A draft you didn’t submit stays private, and nobody will review it. If something
                went wrong, email{" "}
                <a href="mailto:hello@scottylabs.org" className="underline">
                  hello@scottylabs.org
                </a>{" "}
                and tell us what happened.
              </p>
            </details>
            <p className="border-t border-border pt-5">
              <Link
                to="/help/$role"
                params={{ role: "applicant" }}
                className="font-medium text-primary underline underline-offset-4"
              >
                Read the full guide to applying
              </Link>
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
