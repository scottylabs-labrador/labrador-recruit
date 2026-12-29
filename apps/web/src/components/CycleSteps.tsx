import { CYCLE_STAGES } from "@/lib/cycleStatus.ts";
import { cn } from "@/lib/utils";

/** The seven steps of a cycle, with the one it is on marked. */
export function CycleSteps({ status }: { status: string }) {
  const stages = Object.entries(CYCLE_STAGES);
  const current = stages.findIndex(([key]) => key === status);
  return (
    <ol aria-label="Steps of a cycle" className="flex flex-wrap gap-1.5 text-xs">
      {stages.map(([key, stage], index) => (
        <li
          key={key}
          aria-current={index === current ? "step" : undefined}
          className={cn(
            "rounded-full border px-2.5 py-1",
            index === current
              ? "border-primary bg-primary font-semibold text-primary-foreground"
              : index < current
                ? "border-border bg-accent text-foreground"
                : "border-border text-muted-foreground",
          )}
        >
          {stage.short}
        </li>
      ))}
    </ol>
  );
}
