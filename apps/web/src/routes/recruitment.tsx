import { canConfigureCycle, canCreateCycle, canImportApplications } from "@labrador/access-control";
import { createFileRoute, Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import {
  AlertTriangle,
  BarChart3,
  BookOpenCheck,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  LayoutDashboard,
  Settings2,
  Users,
  type LucideIcon,
} from "lucide-react";

import { NewCycleForm } from "@/components/recruitment/NewCycleForm.tsx";
import { EmptyState, ErrorState } from "@/components/recruitment/StateViews.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Label, Select } from "@/components/ui/field.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  type RecruitmentStanding,
  useGlobalRecruitmentUser,
  useRecruitmentUser,
} from "@/hooks/useRecruitmentUser.ts";
import { $api } from "@/lib/apiClient";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/recruitment")({
  component: RecruitmentLayout,
});

type NavPath =
  | "/recruitment/$cycleId"
  | "/recruitment/$cycleId/queue"
  | "/recruitment/$cycleId/applicants"
  | "/recruitment/$cycleId/ranking"
  | "/recruitment/$cycleId/disagreements"
  | "/recruitment/$cycleId/import"
  | "/recruitment/$cycleId/rubric"
  | "/recruitment/$cycleId/exports"
  | "/recruitment/$cycleId/settings";

interface NavItem {
  to: NavPath;
  label: string;
  exact: boolean;
  icon: LucideIcon;
  visible: (standing: RecruitmentStanding) => boolean;
}

function always(): boolean {
  return true;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: "/recruitment/$cycleId", label: "Overview", exact: true, icon: LayoutDashboard, visible: (standing) => standing.isLeadership },
  { to: "/recruitment/$cycleId/queue", label: "Review Applications", exact: false, icon: ClipboardCheck, visible: always },
  { to: "/recruitment/$cycleId/applicants", label: "Applicants", exact: false, icon: Users, visible: (standing) => standing.isLeadership },
  { to: "/recruitment/$cycleId/ranking", label: "Ranking", exact: false, icon: BarChart3, visible: (standing) => standing.isLeadership },
  { to: "/recruitment/$cycleId/disagreements", label: "Disagreements", exact: false, icon: AlertTriangle, visible: (standing) => standing.isLeadership },
  { to: "/recruitment/$cycleId/import", label: "Import", exact: false, icon: FileSpreadsheet, visible: (standing) => canImportApplications({ user: standing.user }) },
  { to: "/recruitment/$cycleId/rubric", label: "Rubric", exact: false, icon: BookOpenCheck, visible: (standing) => canConfigureCycle({ user: standing.user }) },
  { to: "/recruitment/$cycleId/exports", label: "Exports", exact: false, icon: ClipboardList, visible: (standing) => standing.isLeadership },
  { to: "/recruitment/$cycleId/settings", label: "Settings", exact: false, icon: Settings2, visible: (standing) => canConfigureCycle({ user: standing.user }) },
];

function RecruitmentLayout() {
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const cycleId = params.cycleId;
  const standing = useRecruitmentUser(cycleId ?? null);
  const globalUser = useGlobalRecruitmentUser();
  const { data: cycles, isLoading, isError, error } = $api.useQuery("get", "/recruitment/cycles");

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-5 py-8 sm:px-8">
        <Skeleton className="h-9 w-56 rounded-lg" />
        <Skeleton className="mt-5 h-12 w-full max-w-2xl rounded-xl" />
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-36 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-5 py-8 sm:px-8">
        <ErrorState title="Could not load your recruitment cycles" error={error} />
      </div>
    );
  }

  const list = cycles ?? [];

  if (list.length === 0) {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-5 py-10 sm:px-8">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">ScottyLabs · Recruitment</p>
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">Your review workspace</h1>
        <EmptyState title="You are not part of a recruitment cycle yet">
          <p className="max-w-[62ch] text-[0.95rem] leading-7 text-muted-foreground">
            Recruitment data is scoped to a cycle, and you can only see a cycle you hold a membership in. Ask a recruitment admin to add you as a reviewer, committee lead, or recruitment admin, then reload this page.
          </p>
        </EmptyState>
      </div>
    );
  }

  const activeCycle = list.find((cycle) => cycle.id === cycleId);

  if (cycleId !== undefined && activeCycle === undefined) {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-5 py-10 sm:px-8">
        <h1 className="mb-4 text-2xl font-semibold tracking-tight">Recruitment</h1>
        <EmptyState title="You do not have access to this cycle">
          <p className="max-w-[62ch] text-[0.95rem] leading-7 text-muted-foreground">
            You hold no recruitment membership in this cycle, so none of its applicants, reviews, or rankings are visible to you.
          </p>
          <Link to="/recruitment" className="mt-2 rounded-md font-medium text-primary-strong underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            See the cycles you can open
          </Link>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] flex-1 bg-slate-50/80">
      <div className="mx-auto grid min-h-[calc(100vh-4rem)] w-full max-w-[1680px] lg:grid-cols-[252px_minmax(0,1fr)]">
        <aside className="border-b border-slate-200 bg-white lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] lg:border-b-0 lg:border-r">
          <div className="flex items-center gap-3 px-5 pt-5 pb-4">
            <span className="grid size-10 place-items-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-sky-100">
              <ClipboardList className="size-5" aria-hidden />
            </span>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-slate-900">Recruitment</h1>
              <p className="text-xs text-slate-500">Review workspace</p>
            </div>
          </div>

          <div className="px-4 pb-4">
            <Label htmlFor="cycle-picker" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Active cycle</Label>
            <Select
              id="cycle-picker"
              className="w-full rounded-xl border-slate-200 bg-slate-50 text-sm font-medium"
              value={cycleId ?? ""}
              onChange={(event) => {
                const nextId = event.target.value;
                if (nextId === "") return;
                void navigate({ to: "/recruitment/$cycleId", params: { cycleId: nextId } });
              }}
            >
              <option value="">Select a cycle…</option>
              {list.map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.name}</option>)}
            </Select>
          </div>

          {cycleId === undefined ? null : (
            <>
              <p className="px-5 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Workspace</p>
              <nav aria-label="Recruitment sections" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible">
                {NAV_ITEMS.filter((item) => item.visible(standing)).map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      params={{ cycleId }}
                      activeOptions={{ exact: item.exact }}
                      className={cn(
                        "group flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 transition-colors",
                        "hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      )}
                      activeProps={{ className: "bg-sky-50 font-semibold text-sky-900 ring-1 ring-inset ring-sky-100", "aria-current": "page" }}
                    >
                      <Icon className="size-4 shrink-0 text-slate-400 transition-colors group-hover:text-slate-600" aria-hidden />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </>
          )}

          <div className="mx-4 mt-2 hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 lg:block">
            <div className="mb-2 flex items-center gap-2 text-slate-800">
              <span className="grid size-7 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><ClipboardCheck className="size-4" aria-hidden /></span>
              <span className="text-xs font-semibold">Human-led review</span>
            </div>
            <p className="text-xs leading-5 text-slate-500">Scores come from reviewers. The app only calculates and organizes their feedback.</p>
          </div>
        </aside>

        <section className="min-w-0">
          <header className="flex flex-col gap-3 border-b border-slate-200 bg-white/90 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div className="min-w-0">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-700">Recruitment cycle</p>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="truncate text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl">{activeCycle?.name ?? "Choose a cycle"}</h2>
                {activeCycle ? <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium capitalize text-slate-600">{activeCycle.status.replaceAll("_", " ")}</span> : null}
              </div>
            </div>
            <p className="max-w-md text-sm leading-6 text-slate-500">Committee-specific applications, independent reviews, and clear decisions.</p>
          </header>

          <div className="min-w-0 px-5 py-6 sm:px-8 sm:py-8">
            {cycleId === undefined ? (
              <div className="flex flex-col gap-6">
                {canCreateCycle({ user: globalUser }) ? <NewCycleForm /> : null}
                <section aria-labelledby="available-cycles-heading">
                  <div className="mb-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">Your workspace</p>
                      <h3 id="available-cycles-heading" className="text-lg font-semibold tracking-tight">Available cycles</h3>
                    </div>
                    <span className="text-sm text-slate-500">{list.length} {list.length === 1 ? "cycle" : "cycles"}</span>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {list.map((cycle) => (
                      <Card key={cycle.id} className="group overflow-hidden rounded-2xl border-slate-200 bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-md">
                        <div className="h-1 bg-gradient-to-r from-sky-500 via-cyan-400 to-emerald-400" />
                        <CardHeader className="pb-2">
                          <CardTitle className="text-base">
                            <Link to="/recruitment/$cycleId" params={{ cycleId: cycle.id }} className="rounded-md text-slate-900 transition-colors group-hover:text-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                              {cycle.name}
                            </Link>
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="pb-5">
                          <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm">
                            <div><dt className="text-xs text-slate-500">Status</dt><dd className="mt-0.5 font-medium capitalize text-slate-800">{cycle.status.replaceAll("_", " ")}</dd></div>
                            <div><dt className="text-xs text-slate-500">Reviews needed</dt><dd className="mt-0.5 font-medium text-slate-800">{cycle.minimumReviews} per applicant</dd></div>
                            <div className="col-span-2 flex items-center gap-2 pt-1 text-xs text-slate-500"><span className={cn("size-1.5 rounded-full", cycle.blindReviewEnabled ? "bg-emerald-500" : "bg-slate-300")} />Blind review {cycle.blindReviewEnabled ? "on" : "off"}</div>
                          </dl>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                </section>
              </div>
            ) : (
              <Outlet />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
