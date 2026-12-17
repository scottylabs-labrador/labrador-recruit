import { Link } from "@tanstack/react-router";
import { BriefcaseBusiness, ClipboardList, GraduationCap, ShieldCheck, Star } from "lucide-react";

import { UserProfile } from "@/components/user/UserProfile.tsx";
import { $api } from "@/lib/apiClient";
import { useSession } from "@/lib/authClient";

/**
 * The application shell's navigation.
 *
 * Deliberately bare. The student and staff surfaces arrive with #23 and #24,
 * and the links into them belong to a role switcher driven by `GET /v1/me`
 * rather than to a hardcoded list here — somebody with no grants should never
 * see a staff link at all. See `docs/ui.md` section 4.
 */
export function NavBar() {
  const { data: auth } = useSession();
  const surfaces = $api.useQuery("get", "/me", {}, { enabled: auth?.user !== undefined });
  const available = surfaces.data;

  return (
    <nav
      aria-label="Main navigation"
      className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950 text-white shadow-lg shadow-slate-950/10"
    >
      <div className="mx-auto flex min-h-16 w-full max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="flex min-w-0 items-center gap-5">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300"
          >
            <span className="grid size-9 place-items-center rounded-xl bg-cyan-300 text-slate-950">
              <ClipboardList className="size-5" aria-hidden="true" />
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-semibold tracking-tight">ScottyLabs</span>
              <span className="block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-400">
                Recruit
              </span>
            </span>
          </Link>

          <div className="hidden h-8 w-px bg-white/10 sm:block" aria-hidden="true" />
          <div className="flex flex-wrap items-center gap-1">
            <Link
              to="/recruit"
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
            >
              <ClipboardList className="size-4 text-slate-400" aria-hidden="true" />
              Explore
            </Link>
            {auth?.user && available?.applicant ? (
              <Link
                to="/app/dashboard"
                className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
              >
                <GraduationCap className="size-4 text-slate-400" aria-hidden="true" />
                My application
              </Link>
            ) : null}
            {auth?.user && available?.staff ? (
              <>
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
                >
                  <BriefcaseBusiness className="size-4 text-slate-400" aria-hidden="true" />
                  Staff workspace
                </Link>
                <Link
                  to="/review"
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
                >
                  <Star className="size-4 text-slate-400" aria-hidden="true" />
                  Review queue
                </Link>
              </>
            ) : null}
            {auth?.user && available?.adminSetup ? (
              <Link
                to={"/admin/setup" as never}
                className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-cyan-200 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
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
