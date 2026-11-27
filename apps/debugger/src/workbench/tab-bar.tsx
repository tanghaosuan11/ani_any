import type { DebugSession } from "@aniany/debug-contracts";
import type { RunSummary } from "@/types";
import { cn } from "@/lib/utils";
import { sessionStore } from "../session/store";

export function TabBar({ tabs, activeTabId, runs }: { tabs: DebugSession[]; activeTabId: string; runs: RunSummary[] }) {
  if (tabs.length === 0) return null;
  return (
    <div className="flex items-center gap-1 overflow-x-auto border-b border-border px-2.5 py-1">
      {tabs.map((tab) => {
        const run = runs.find((candidate) => candidate.runId === tab.runId);
        const label = `${tab.sourceId === "fixture" ? "[fixture] " : ""}${run?.question ?? tab.runId.slice(-8)}`;
        return (
          <div
            key={tab.id}
            className={cn(
              "group flex max-w-[280px] shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px]",
              tab.id === activeTabId ? "border-primary/35 bg-primary/5 text-foreground" : "border-transparent text-muted-foreground hover:bg-accent/60"
            )}
          >
            <button className="truncate text-left" title={`${tab.sourceId}/${tab.runId}`} onClick={() => sessionStore.activate(tab.id)}>
              {label}
            </button>
            {tabs.length > 1 ? (
              <button
                className="shrink-0 px-0.5 text-muted-foreground/60 hover:text-foreground"
                title="关闭标签"
                onClick={() => sessionStore.close(tab.id)}
              >
                ×
              </button>
            ) : null}
          </div>
        );
      })}
      <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{tabs.length} 个标签</span>
    </div>
  );
}
