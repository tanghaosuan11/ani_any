import type { RunDetail, RunSummary } from "../types";
import type { NoteMap } from "@/lib/run-notes";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorBox, KvGrid, Muted } from "./common";
import { JsonTree } from "./json-tree";

export function RailTitle({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{children}</div>;
}

export function RunList({
  runs,
  search,
  currentId,
  notes,
  onlyStarred,
  onlyFailed,
  onOpen,
  onToggleStar,
}: {
  runs: RunSummary[];
  search: string;
  currentId: string | undefined;
  notes: NoteMap;
  onlyStarred: boolean;
  onlyFailed: boolean;
  onOpen(runId: string, options?: { newTab?: boolean }): void;
  onToggleStar(runId: string): void;
}) {
  const query = search.trim().toLowerCase();
  const shown = runs
    .filter(
      (run) =>
        (!onlyStarred || notes[run.runId]?.star) &&
        (!onlyFailed || run.status === "failed") &&
        (!query || `${run.runId} ${run.question} ${run.label ?? ""} ${run.domain ?? ""} ${run.source}`.toLowerCase().includes(query))
    )
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (shown.length === 0) return <Muted className="px-1 py-2">没有匹配的运行</Muted>;

  const groups = new Map<string, RunSummary[]>();
  for (const run of shown) {
    const list = groups.get(run.question) ?? [];
    list.push(run);
    groups.set(run.question, list);
  }

  return (
    <div className="flex flex-col gap-1.5">
      {[...groups.entries()].map(([question, list]) => (
        <div key={question} className="flex flex-col gap-1">
          <div className="flex items-baseline gap-1 px-1 text-[10px] leading-4 text-muted-foreground" title={question}>
            <span className="truncate">{question}</span>
            <span className="shrink-0">{list.length}</span>
          </div>
          {list.map((run) => (
            <RunItem
              key={run.runId}
              run={run}
              currentId={currentId}
              note={notes[run.runId]}
              onOpen={onOpen}
              onToggleStar={onToggleStar}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function RunItem({
  run,
  currentId,
  note,
  onOpen,
  onToggleStar,
}: {
  run: RunSummary;
  currentId: string | undefined;
  note: NoteMap[string] | undefined;
  onOpen(runId: string, options?: { newTab?: boolean }): void;
  onToggleStar(runId: string): void;
}) {
  const failed = run.status === "failed";
  const running = run.status !== "completed" && !failed;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(event) => onOpen(run.runId, { newTab: event.metaKey || event.ctrlKey })}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        onOpen(run.runId, { newTab: true });
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(run.runId);
        }
      }}
      className={cn(
        "grid cursor-pointer grid-cols-[auto_1fr_auto] gap-x-2 gap-y-0.5 rounded-lg border border-border/60 bg-card px-2.5 py-1.5 text-left transition-colors hover:border-border hover:bg-accent/50",
        currentId === run.runId && "border-primary/35 bg-primary/5 ring-1 ring-primary/10 hover:bg-primary/5"
      )}
    >
      <span className="font-mono text-[11px] text-muted-foreground">{run.createdAt.slice(5, 16).replace("T", " ")}</span>
      <span className="truncate text-[10.5px] text-muted-foreground">
        {run.label ?? run.domain ?? run.source} · {run.runId.slice(-6)}
      </span>
      <button
        onClick={(event) => {
          event.stopPropagation();
          onToggleStar(run.runId);
        }}
        className={cn("self-center px-0.5 text-[11px]", note?.star ? "text-amber-500" : "text-muted-foreground/50 hover:text-amber-500")}
        title={note?.star ? "取消收藏" : "收藏"}
      >
        {note?.star ? "★" : "☆"}
      </button>
      <span className={cn("size-1.5 self-center rounded-full ring-2 ring-card", failed ? "bg-red-500" : running ? "bg-amber-500" : "bg-emerald-500")} />
      {note?.note ? <span className="col-span-full truncate text-[10.5px] text-amber-700">✎ {note.note}</span> : null}
    </div>
  );
}

export function StageRail({ detail, active, onOpen }: { detail: RunDetail | null; active: string; onOpen(stageId: string): void }) {
  if (!detail) return null;
  const items: Array<{ id: string; label: string; status?: string; title: string }> = [
    ...detail.manifest.stageRuns.map((run) => ({
      id: run.stageId,
      label: run.stageId,
      status: run.status,
      title: `${run.status} · attempts ${run.attempts} · repairs ${run.repairs}${run.skipReason ? ` · ${run.skipReason}` : ""}`,
    })),
    { id: "__diagnose", label: "诊断", title: "失败/跳过/重试/compile 诊断/编辑/最慢阶段的汇总" },
    { id: "__edits", label: "编辑", title: "这个 run 的所有编辑与影响的下游阶段" },
    { id: "__models", label: "模型调用", title: "这次运行里所有模型调用" },
    { id: "__artifacts", label: "产物对比", title: "任意两个阶段产物（可跨 run）做叶子级 diff" },
    { id: "__diff", label: "对比", title: "和另一次运行比阶段 hash" },
    { id: "__graph", label: "产物图", title: "这次运行的产物依赖图" },
  ];
  return (
    <div className="flex flex-col gap-px">
      {items.map((item) => (
        <button
          key={item.id}
          title={item.title}
          onClick={() => onOpen(item.id)}
          className={cn(
            "flex cursor-pointer items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-[12.5px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground",
            active === item.id && "border-primary/25 bg-primary/5 font-medium text-foreground"
          )}
        >
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              item.status === "failed"
                ? "bg-red-400"
                : item.status === "skipped"
                  ? "bg-amber-400"
                  : item.status === undefined
                    ? "border border-border-strong"
                    : "bg-emerald-400"
            )}
          />
          <span className="truncate">{item.label}</span>
        </button>
      ))}
    </div>
  );
}

export function MetaPanel({
  detail,
  onOpenRun,
  onCompareRun,
}: {
  detail: RunDetail;
  onOpenRun?(runId: string): void;
  onCompareRun?(runId: string): void;
}) {
  const meta = detail.meta;
  const rows: Array<[string, string | number]> = [];
  rows.push(["问题", meta?.question ?? "(未知)"]);
  rows.push(["状态", detail.manifest.status]);
  if (meta?.source) rows.push(["来源", meta.source]);
  if (meta?.domain) rows.push(["领域", meta.domain]);
  if (meta?.label) rows.push(["标签", meta.label]);
  if (meta?.model) rows.push(["模型", meta.model]);
  if (meta?.createdAt) rows.push(["创建", meta.createdAt.replace("T", " ").slice(0, 19)]);
  if (meta?.durationMs !== undefined) rows.push(["课程时长", `${(meta.durationMs / 1000).toFixed(1)}s`]);
  if (detail.timing?.totalMs !== undefined) rows.push(["生成耗时", `${(detail.timing.totalMs / 1000).toFixed(1)}s`]);
  if (detail.timing?.tokens) {
    rows.push(["tokens", `in ${detail.timing.tokens.input} / out ${detail.timing.tokens.output} / reasoning ${detail.timing.tokens.reasoning}`]);
  }
  rows.push(["阶段", `${detail.manifest.stageRuns.length} 个`]);
  const parentRunId = meta?.parentRunId;
  return (
    <div>
      <KvGrid rows={rows} single />
      {parentRunId ? (
        <div className="my-1 flex items-center gap-1.5 text-[11px]">
          <span className="text-muted-foreground">来源运行</span>
          <button className="font-mono hover:underline" title={parentRunId} onClick={() => onOpenRun?.(parentRunId)}>
            {parentRunId.slice(-8)}
          </button>
          {onCompareRun ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-5 px-1 text-[10px] text-muted-foreground"
              onClick={() => onCompareRun(parentRunId)}
              title="与来源运行并排对比 compile"
            >
              并排对比
            </Button>
          ) : null}
        </div>
      ) : null}
      {detail.error && <ErrorBox>{detail.error}</ErrorBox>}
      {meta?.routing !== undefined && (
        <details className="my-1">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">路由决策</summary>
          <JsonTree value={meta.routing} openDepth={0} />
        </details>
      )}
      {detail.timing?.stages && detail.timing.stages.length > 0 ? <TimingBars stages={detail.timing.stages} totalMs={detail.timing.totalMs} /> : null}
    </div>
  );
}

function TimingBars({ stages, totalMs }: { stages: Array<{ stageId: string; status: string; ms: number }>; totalMs?: number }): React.JSX.Element {
  const max = Math.max(1, ...stages.map((stage) => stage.ms));
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground">
        阶段耗时{totalMs === undefined ? "" : ` · 总 ${(totalMs / 1000).toFixed(1)}s`}
      </summary>
      <div className="mt-1 flex flex-col gap-0.5">
        {stages
          .slice()
          .sort((a, b) => b.ms - a.ms)
          .map((stage) => (
            <div key={stage.stageId} className="flex items-center gap-1.5 text-[10.5px]">
              <span className="w-20 shrink-0 truncate text-muted-foreground" title={stage.stageId}>
                {stage.stageId}
              </span>
              <span className="h-1.5 rounded-full bg-primary/60" style={{ width: `${Math.max(2, (stage.ms / max) * 100)}%` }} />
              <span className="ml-auto font-mono text-muted-foreground">{formatMs(stage.ms)}</span>
            </div>
          ))}
      </div>
    </details>
  );
}

function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}
