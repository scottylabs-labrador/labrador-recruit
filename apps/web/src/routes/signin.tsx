import { createFileRoute, Link } from "@tanstack/react-router";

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
        <img
          src="/terrier.webp"
          alt=""
          className="mx-auto h-56 w-full rounded-md object-cover object-[center_43%] sm:h-72 md:h-auto"
        />
      </div>
      <div className="min-w-0 self-center">
        <p className="font-mono text-xs tracking-widest text-primary-strong uppercase">
          ScottyLabs Recruit
        </p>
        <h1 className="mt-2 font-serif text-5xl tracking-tight">Sign in</h1>
        <p className="mt-3 text-[0.95rem] leading-7 text-muted-foreground">
          Use your CMU Andrew ID to access your applications or staff workspace.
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
              You will be sent to CMU to sign in. You will be returned to{" "}
              <span className="font-medium wrap-anywhere">{redirect}</span> afterwards.
            </p>
          </div>
        ) : (
          <div className="mt-8 rounded-md border border-stone-300 bg-white p-5">
            <h2 className="text-sm font-semibold">Single sign-on is not available yet</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {identityProvider.passwordSignInEnabled
                ? "Use the local sign-in form above for testing."
                : "CMU sign-in is unavailable on this site. You can still browse the committees. Please check back later or contact ScottyLabs for help."}
            </p>
          </div>
        )}

        <section aria-labelledby="data-use" className="mt-8 border-t border-stone-300 pt-6">
          <h2 id="data-use" className="text-base font-semibold">
            Your data
          </h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-muted-foreground">
            <li>
              ScottyLabs members score applications. Applicants are not evaluated by any model.
            </li>
            <li>
              Your selected teams' directors and assigned reviewers can read submissions. Senior
              Advisory Board members can review submissions across all seven teams.
            </li>
            <li>CMU provides your name and Andrew ID. You can edit your other profile details.</li>
            <li>Your drafts save automatically and stay private until you submit.</li>
          </ul>
        </section>

        <section aria-labelledby="trouble" className="mt-6">
          <h2 id="trouble" className="text-base font-semibold">
            If sign-in does not work
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            If a permissions issue is blocking your access, a ScottyLabs administrator can fix it.
            Tell us which page you were trying to open and what happened. Never send your password.
          </p>
          <a
            href="mailto:hello@scottylabs.org"
            className="mt-3 inline-block text-sm font-medium underline"
          >
            Contact ScottyLabs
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
