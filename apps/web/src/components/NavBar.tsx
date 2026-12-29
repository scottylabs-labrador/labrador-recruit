import { Link, useLocation } from "@tanstack/react-router";
import {
  BriefcaseBusiness,
  CircleHelp,
  ClipboardList,
  GraduationCap,
  ShieldCheck,
  Star,
} from "lucide-react";

import { UserProfile } from "@/components/user/UserProfile.tsx";
import { $api } from "@/lib/apiClient";
import { useSession } from "@/lib/authClient";

/** Links follow the capabilities returned by the server for the current session. */
export function NavBar() {
  const { data: auth } = useSession();
  const surfaces = $api.useQuery("get", "/me", {}, { enabled: auth?.user !== undefined });
  const available = surfaces.data;
  // Setup lives under /admin too, and two highlighted links say nothing.
  const inSetup = useLocation({
    select: (location) => location.pathname.startsWith("/admin/setup"),
  });

  return (
    <nav
      aria-label="Main navigation"
      className="relative z-40 border-b bg-background md:sticky md:top-0"
    >
      <div className="mx-auto flex min-h-16 w-full max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-8">
        <div className="contents lg:flex lg:min-w-0 lg:items-center lg:gap-3">
          <Link
            to="/"
            className="isolate flex shrink-0 items-center gap-3 bg-background rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
          >
            <img src="/scottylabs.svg" width="177" height="37" alt="ScottyLabs" className="w-36" />
            <span className="border-l pl-3 text-xs font-semibold tracking-[0.15em] text-primary uppercase">
              Recruit
            </span>
          </Link>

          <div className="hidden h-8 w-px bg-border lg:block" aria-hidden="true" />
          <div className="order-last flex w-full flex-wrap items-center gap-1 lg:order-none lg:w-auto max-sm:gap-0">
            <Link to="/recruit" className="portal-link">
              <ClipboardList className="size-4 text-primary" aria-hidden="true" />
              Home
            </Link>
            {auth?.user && available?.applicant ? (
              <Link to="/app/dashboard" className="portal-link">
                <GraduationCap className="size-4 text-primary" aria-hidden="true" />
                My application
              </Link>
            ) : null}
            {auth?.user && available?.staff && !available.reviewerOnly ? (
              <>
                <Link to="/admin" className="portal-link" activeOptions={{ exact: inSetup }}>
                  <BriefcaseBusiness className="size-4 text-primary" aria-hidden="true" />
                  Committees
                </Link>
              </>
            ) : null}
            {auth?.user && (available?.staff || available?.boardReviewer) ? (
              <>
                <Link to="/review" className="portal-link">
                  <Star className="size-4 text-primary" aria-hidden="true" />
                  My reviews
                </Link>
              </>
            ) : null}
            {auth?.user && available?.adminSetup ? (
              <Link to={"/admin/setup" as never} className="portal-link">
                <ShieldCheck className="size-4" aria-hidden="true" />
                Setup
              </Link>
            ) : null}
            <Link to="/help" className="portal-link">
              <CircleHelp className="size-4 text-primary" aria-hidden="true" />
              Help
            </Link>
          </div>
        </div>
        <UserProfile />
      </div>
    </nav>
  );
}
