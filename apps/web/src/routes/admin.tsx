import { createFileRoute, Link, Outlet, redirect, useLocation } from "@tanstack/react-router";

import { ReleaseDecisions } from "@/components/Decisions.tsx";
import { DeveloperNotice } from "@/components/DeveloperAccess.tsx";
import { RecruitArt } from "@/components/recruit/RecruitArt.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { authClient } from "@/lib/authClient";

/**
 * The staff surface, and the guard in front of it.
 *
 * **The guard is a navigation courtesy, not the security boundary.** Every
 * endpoint behind these pages resolves the caller's live grants per request and
 * refuses on its own — and refuses with 404, so a page reached by guessing a
 * URL tells somebody nothing. What this achieves is that a staff member
 * following a link while signed out gets a sign-in page that returns them to
 * where they were going, rather than a screen full of failed requests.
 *
 * There is deliberately no role check here. Authority is per cycle and per
 * committee, so "is this person staff" is not a question with an answer at this
 * level - the only honest check is the one each endpoint already makes.
 */
export const Route = createFileRoute("/admin")({
  beforeLoad: async ({ location }) => {
    const { data } = await authClient.getSession();
    if (!data) {
      throw redirect({ to: "/signin", search: { redirect: location.href } });
    }
  },
  component: AdminLayout,
});

function AdminLayout() {
  const location = useLocation();
  const path = location.pathname.replace(/\/$/, "");

  return path === "/admin" ? <AdminHome /> : <Outlet />;
}

function AdminHome() {
  const surfaces = $api.useQuery("get", "/me", {});

  if (surfaces.isPending) {
    return (
      <main className="mx-auto w-full max-w-[1100px] px-4 py-8 sm:px-6 sm:py-12">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-6 h-28 w-full" />
      </main>
    );
  }

  if (surfaces.isError) {
    return (
      <main className="mx-auto w-full max-w-[1100px] px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Staff workspace</h1>
        <p role="alert" className="mt-3 max-w-[62ch] text-sm leading-6 text-muted-foreground">
          Your staff access could not be loaded. Refresh the page, and contact a ScottyLabs admin if
          the problem continues.
        </p>
      </main>
    );
  }

  const cycles = surfaces.data?.staffCycles ?? [];

  return (
    <main className="mx-auto w-full max-w-[1100px] px-4 py-8 sm:px-6 sm:py-12">
      <header className="workspace-intro">
        <div className="max-w-[62ch]">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            ScottyLabs Recruit
          </p>
          <h1 className="mt-2 text-4xl tracking-tight sm:text-5xl">Staff workspace</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Choose a recruitment cycle to manage its committee forms. Your access is checked by the
            server for each cycle.
          </p>
          {surfaces.data?.adminSetup ? (
            <Link
              to={"/admin/setup" as never}
              className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Open recruitment setup
            </Link>
          ) : null}
        </div>
        <RecruitArt scene="calendar" className="staff-art" />
      </header>

      {surfaces.data?.developerUntil ? (
        <DeveloperNotice
          until={surfaces.data.developerUntil}
          onEnded={() => void surfaces.refetch()}
        />
      ) : null}

      {cycles.length === 0 ? (
        <section className="mt-8 rounded-2xl border border-dashed border-border bg-card p-6 sm:p-8">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            No staff cycles are available yet
          </h2>
          <p className="mt-2 max-w-[62ch] text-sm leading-6 text-muted-foreground">
            A recruitment administrator needs to grant you access to a cycle before it appears here.
          </p>
        </section>
      ) : (
        <section aria-labelledby="cycle-list" className="mt-8">
          <h2
            id="cycle-list"
            className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
          >
            Your cycles
          </h2>
          <ul className="mt-3 grid gap-4 sm:grid-cols-2">
            {cycles.map((cycle) => (
              <li key={cycle.id}>
                <Link
                  to={`/admin/cycles/${cycle.id}/forms` as never}
                  className="group flex min-h-24 items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>
                    <span className="block text-base font-semibold tracking-tight text-foreground group-hover:text-primary-strong">
                      {cycle.name}
                    </span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      Manage committee forms
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-xl text-primary">
                    →
                  </span>
                </Link>
                {surfaces.data?.canAssignDirectors && (
                  <ReleaseDecisions cycleId={cycle.id} name={cycle.name} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
