import { createFileRoute, Link } from "@tanstack/react-router";

import { TestCyclePage } from "@/components/TestCycle.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { $api } from "@/lib/apiClient";
import { absenceIsNormal } from "@/lib/queryClient";

export const Route = createFileRoute("/admin/test-cycle")({ component: TestCycleRoute });

/** Practice for developers, on a cycle where everybody is made up (ADR 0014). */
function TestCycleRoute() {
  const sandbox = $api.useQuery("get", "/sandbox", {}, absenceIsNormal);
  return (
    <main className="mx-auto w-full max-w-[900px] px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-4xl tracking-tight sm:text-5xl">Test cycle</h1>
      {sandbox.isPending ? (
        <Skeleton className="mt-6 h-52 w-full" />
      ) : sandbox.isError ? (
        <>
          <p role="alert" className="mt-4 max-w-[62ch] leading-7">
            The test cycle is for people with developer access. The Director of ScottyLabs can give
            it to you.
          </p>
          <Link to="/recruit" className="mt-4 inline-block font-medium underline">
            Go to the home page
          </Link>
        </>
      ) : (
        <TestCyclePage state={sandbox.data} />
      )}
    </main>
  );
}
