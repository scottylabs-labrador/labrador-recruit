import { createFileRoute, Link, Outlet, redirect, useLocation } from "@tanstack/react-router";

import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { authClient } from "@/lib/authClient";
import { formatDeadline } from "@/lib/formatDate.ts";
import { absenceIsNormal } from "@/lib/queryClient";

/**
 * The applicant surface, and the guard in front of it.
 *
 * **The guard is a navigation courtesy, not the security boundary.** Every
 * endpoint behind these pages refuses an unauthenticated request on its own,
 * and every one of them is scoped to the caller's own profile. What this
 * achieves is that somebody following a link while signed out gets a sign-in
 * page that returns them to where they were going, instead of a page full of
 * failed requests. See `docs/authorization.md`.
 */
export const Route = createFileRoute("/app")({
  beforeLoad: async ({ location }) => {
    const { data } = await authClient.getSession();
    if (!data) {
      /*
       * `location.href` rather than `pathname`, so a link carrying search
       * params survives the round trip. The sign-in page validates it back to
       * a same-site path before using it.
       */
      throw redirect({ to: "/signin", search: { redirect: location.href } });
    }
  },
  component: ApplicantLayout,
});

function ApplicantLayout() {
  const dashboard = useLocation({ select: (location) => location.pathname === "/app/dashboard" });
  const profile = $api.useQuery("get", "/me/profile", {}, absenceIsNormal);

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-border bg-card">
        {!dashboard && (profile.isPending || profile.data) ? (
          <div className="mx-auto w-full max-w-[1400px] px-6 pt-4">
            {profile.data ? (
              <p className="text-sm text-muted-foreground">
                <strong className="text-foreground">{profile.data.cycleName}</strong> · Closes{" "}
                {formatDeadline(profile.data.closesAt, "America/New_York")}
              </p>
            ) : (
              <Skeleton className="h-5 w-56" />
            )}
          </div>
        ) : null}

        <nav aria-label="Your application" className="mx-auto w-full max-w-[1400px] px-6">
          <ul className="-mb-px flex flex-wrap gap-1 text-sm">
            {[
              { to: "/app/dashboard", label: "Dashboard" },
              { to: "/app/apply/common", label: "Shared questions" },
              { to: "/app/committees", label: "Committees" },
              { to: "/app/review", label: "Review & submit" },
              { to: "/app/submissions", label: "History" },
              { to: "/app/profile", label: "Profile" },
            ].map((item) => (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="inline-block border-b-2 border-transparent px-3 py-2 text-muted-foreground hover:text-foreground"
                  activeProps={{ className: "border-primary text-foreground font-medium" }}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <Outlet />
    </div>
  );
}
