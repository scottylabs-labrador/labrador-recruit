import { createFileRoute, Link } from "@tanstack/react-router";

import { Badge } from "@/components/ui/badge.tsx";
import { $api } from "@/lib/apiClient";
import { useSession } from "@/lib/authClient";
import { GUIDES, guideFor } from "@/lib/guides.ts";

export const Route = createFileRoute("/help/")({ component: HelpPage });

function HelpPage() {
  const { data: auth } = useSession();
  const me = $api.useQuery("get", "/me", {}, { enabled: auth?.user !== undefined });
  const yours = me.data ? guideFor(me.data) : null;
  const guides = [...GUIDES].sort((a, b) => Number(b.slug === yours) - Number(a.slug === yours));
  return (
    <div className="mx-auto w-full max-w-[1000px] px-6 py-10">
      <h1 className="text-4xl tracking-tight sm:text-5xl">Help</h1>
      <p className="mt-3 max-w-[62ch] leading-7 text-muted-foreground">
        ScottyLabs Recruit is where students apply to our committees, and where the committees
        choose who joins. Pick what you’re here to do.
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {guides.map((guide) => (
          <li key={guide.slug}>
            <Link
              to="/help/$role"
              params={{ role: guide.slug }}
              className="group flex h-full flex-col rounded-2xl border bg-card p-5 shadow-sm transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-lg font-semibold group-hover:text-primary-strong">
                  {guide.name}
                </span>
                {guide.slug === yours ? <Badge variant="success">For you</Badge> : null}
              </span>
              <span className="mt-1 leading-7 text-muted-foreground">
                This is you if {guide.you}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-8 leading-7 text-muted-foreground">
        Want to look around first?{" "}
        <a
          href="/demo.html"
          className="font-medium text-primary underline underline-offset-4"
          target="_blank"
          rel="noreferrer"
        >
          Try the demo
        </a>
        , where everyone is made up. Still stuck? Email{" "}
        <a
          href="mailto:hello@scottylabs.org"
          className="font-medium text-primary underline underline-offset-4"
        >
          hello@scottylabs.org
        </a>
        .
      </p>
    </div>
  );
}
