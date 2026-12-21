import { createFileRoute, Link } from "@tanstack/react-router";

import { RecruitArt } from "@/components/recruit/RecruitArt.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SignInForm } from "@/components/user/SignInForm";
import { useIdentityProvider } from "@/hooks/useIdentityProvider";
import { signIn } from "@/lib/authClient";

/**
 * Where to send the person once they are signed in.
 *
 * Validated to a same-site path. A `redirect` that could be an absolute URL
 * would make this page an open redirector: a link to our own sign-in that
 * lands somebody on an attacker's copy of it, with our domain in the part of
 * the URL they actually read. So anything that is not a plain path starting
 * with a single `/` is discarded in favour of the dashboard.
 */
function safeRedirect(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return "/app/dashboard";
  }
  return value;
}

export const Route = createFileRoute("/signin")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: safeRedirect(search["redirect"]),
  }),
  component: SignInPage,
});

function SignInPage() {
  const { redirect } = Route.useSearch();
  const identityProvider = useIdentityProvider();

  return (
    <div className="mx-auto grid w-full max-w-[1140px] gap-10 px-5 py-8 sm:px-8 md:grid-cols-2 md:gap-14 md:py-14">
      <div className="min-w-0 self-start">
        <RecruitArt scene="signin" className="mx-auto w-full max-w-56 md:max-w-md" />
      </div>
      <div className="min-w-0 self-center">
        <p className="font-mono text-xs tracking-widest text-primary-strong uppercase">
          ScottyLabs Recruit
        </p>
        <h1 className="mt-2 font-serif text-5xl tracking-tight">Sign in</h1>
        <p className="mt-3 text-[0.95rem] leading-7 text-muted-foreground">
          Use your Andrew ID to get to your applications or the staff workspace.
        </p>

        {identityProvider.passwordSignInEnabled ? <SignInForm /> : null}

        {identityProvider.isPending ? (
          <p role="status">Checking sign-in options...</p>
        ) : identityProvider.configured ? (
          <div className="mt-8">
            <Button className="min-h-12 w-full text-base" onClick={() => signIn(redirect)}>
              Sign in with your Andrew ID
            </Button>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              CMU will send you back to the page you were opening once you’re signed in.
            </p>
          </div>
        ) : (
          <div className="mt-8 rounded-md border border-border bg-card p-5">
            <h2 className="text-sm font-semibold">CMU sign-in isn’t set up here yet</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {identityProvider.passwordSignInEnabled
                ? "Use the local sign-in form above for testing."
                : "You can still look through the committees. Check back later, or email us if you’re stuck."}
            </p>
          </div>
        )}

        <section aria-labelledby="data-use" className="mt-8 border-t border-border pt-6">
          <h2 id="data-use" className="text-base font-semibold">
            Your data
          </h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-muted-foreground">
            <li>
              People at ScottyLabs score applications. Applicants are not evaluated by any model.
            </li>
            <li>
              The directors of the committees you choose, and the reviewers they assign, can read
              what you submit. Some reviewers read for more than one committee.
            </li>
            <li>CMU gives us your name and Andrew ID.</li>
            <li>Drafts save on their own and stay private until you submit.</li>
          </ul>
        </section>

        <section aria-labelledby="trouble" className="mt-6">
          <h2 id="trouble" className="text-base font-semibold">
            Trouble signing in?
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            If you can’t open a page you need, a ScottyLabs administrator can fix it. Tell us which
            page it was and what happened. Never send us your password.
          </p>
          <a
            href="mailto:hello@scottylabs.org"
            className="mt-3 inline-block text-sm font-medium underline"
          >
            Email hello@scottylabs.org
          </a>
        </section>

        <p className="mt-6 text-sm">
          <Link to="/recruit" className="underline">
            Back to the committees
          </Link>
        </p>
      </div>
    </div>
  );
}
