import { Link } from "@tanstack/react-router";
import { ClipboardList, ChevronRight } from "lucide-react";

import { UserProfile } from "@/components/user/UserProfile.tsx";

export function NavBar() {
  return (
    <nav className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-slate-800/80 bg-slate-950 px-4 text-white shadow-lg shadow-slate-950/10 sm:px-6" aria-label="Main navigation">
      <div className="flex items-center gap-6">
        <Link to="/" className="flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300">
          <span className="grid size-9 place-items-center rounded-xl bg-cyan-400 text-slate-950 shadow-sm shadow-cyan-300/30">
            <ClipboardList className="size-5" aria-hidden />
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold tracking-tight">ScottyLabs</span>
            <span className="block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-400">Recruit</span>
          </span>
        </Link>
        <Link
          to="/recruitment"
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/8 hover:text-white"
          activeProps={{ className: "bg-white/10 text-white", "aria-current": "page" }}
        >
          Recruitment
          <ChevronRight className="size-4 text-slate-500" aria-hidden />
        </Link>
      </div>
      <div className="flex items-center gap-4">
        <span className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300 md:flex">
          <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden />
          Internal review workspace
        </span>
        <UserProfile />
      </div>
    </nav>
  );
}
