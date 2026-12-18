import { Link } from "@tanstack/react-router";
import { BriefcaseBusiness, ClipboardList, GraduationCap, ShieldCheck, Star } from "lucide-react";

import { UserProfile } from "@/components/user/UserProfile.tsx";
import { $api } from "@/lib/apiClient";
import { useSession } from "@/lib/authClient";

/** Links follow the capabilities returned by the server for the current session. */
export function NavBar() {
  const { data: auth } = useSession();
  const surfaces = $api.useQuery("get", "/me", {}, { enabled: auth?.user !== undefined });
  const available = surfaces.data;

  return (
    <nav
      aria-label="Main navigation"
      className="relative z-40 bg-[#252421] text-white md:sticky md:top-0"
    >
      <div className="mx-auto flex min-h-16 w-full max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-8">
        <div className="contents lg:flex lg:min-w-0 lg:items-center lg:gap-5">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-200"
          >
            <span className="tartan-mark" aria-hidden="true" />
            <span className="leading-tight">
              <span className="block text-lg font-bold tracking-tight">ScottyLabs</span>
              <span className="block text-[10px] font-medium uppercase tracking-[0.2em] text-stone-300">
                Recruit
              </span>
            </span>
          </Link>

          <div className="hidden h-8 w-px bg-white/10 lg:block" aria-hidden="true" />
          <div className="order-last flex w-full flex-wrap items-center gap-1 lg:order-none lg:w-auto">
            <Link
              to="/recruit"
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-stone-200 transition aria-current:bg-white/10 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
            >
              <ClipboardList className="size-4 text-stone-300" aria-hidden="true" />
              Explore
            </Link>
            {auth?.user && available?.applicant ? (
              <Link
                to="/app/dashboard"
                className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-stone-200 transition aria-current:bg-white/10 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
              >
                <GraduationCap className="size-4 text-stone-300" aria-hidden="true" />
                My application
              </Link>
            ) : null}
            {auth?.user && available?.staff ? (
              <>
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-stone-200 transition aria-current:bg-white/10 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
                >
                  <BriefcaseBusiness className="size-4 text-stone-300" aria-hidden="true" />
                  Staff workspace
                </Link>
                <Link
                  to="/review"
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-stone-200 transition aria-current:bg-white/10 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
                >
                  <Star className="size-4 text-stone-300" aria-hidden="true" />
                  Review queue
                </Link>
              </>
            ) : null}
            {auth?.user && available?.adminSetup ? (
              <Link
                to={"/admin/setup" as never}
                className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-amber-100 transition aria-current:bg-white/10 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
              >
                <ShieldCheck className="size-4" aria-hidden="true" />
                Admin setup
              </Link>
            ) : null}
          </div>
        </div>
        <UserProfile />
      </div>
    </nav>
  );
}
