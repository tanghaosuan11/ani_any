import { useEffect, useMemo, useRef, useState } from "react";
import type { FixtureVerifyResult, FixtureVerifySummary } from "@aniany/debug-contracts";
import type { RunSummary } from "@/types";
import {
  aggregateFixtureStages,
  diffFixtureStages,
  fixtureSummaryMarkdown,
  summarizeFixtureResults,
  type FixtureShift,
} from "@aniany/debug-core";
import { data } from "../data/client";
import { readVerify, writeVerify } from "@/lib/verify-cache";
import { runVerifyQueue } from "@/lib/verify-queue";
import { errorOf, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorBox, KvGrid, Muted } from "./common";

/** 本次页面会话里刚跑完的验证：关掉面板再打开不算「上次」。 */
let lastFreshAt: string | undefined;

interface Progress {
  done: number;
  total: number;
  current?: string;
  startedAt: number;
}

/**
 * 回归验证：逐个现算冻结 fixture（分条执行，可看进度、可取消、可只跑子集），
 * 按阶段聚合看影响面，并与上次完整验证对比。
 */
export function RegressionPanel({ onClose, onOpen }: { onClose(): void; onOpen(runId: string, stageId?: string): void }) {
  const stored = useMemo(() => readVerify(), []);
  const [fixtures, setFixtures] = useState<RunSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [results, setResults] = useState<FixtureVerifyResult[] | null>(null);
  const [cached, setCached] = useState<FixtureVerifySummary | null>(stored?.summary ?? null);
  const [at, setAt] = useState<string | undefined>(stored?.at);
  const [scope, setScope] = useState<{ total: number; all: boolean; cancelled: boolean } | null>(null);
  const [shift, setShift] = useState<FixtureShift | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [fresh, setFresh] = useState(stored?.at !== undefined && stored.at === lastFreshAt);
  const cancelRef = useRef(false);

  // 关掉面板时停掉队列：当前这条跑完就结束，不再继续发请求。
  useEffect(() => () => {
    cancelRef.current = true;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void data
      .listRuns("fixture")
      .then((list) => {
        if (cancelled) return;
        setFixtures(list);
        setSelected(list.map((run) => run.runId));
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(`读取 fixture 列表失败：${errorOf(cause)}`);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!progress) return;
    const timer = setInterval(() => setElapsed((performance.now() - progress.startedAt) / 1000), 500);
    return () => clearInterval(timer);
  }, [progress]);

  const summary = useMemo(() => (results ? summarizeFixtureResults(results) : cached), [results, cached]);
  const aggregates = useMemo(() => (summary ? aggregateFixtureStages(summary) : []), [summary]);
  const shownAt = loading || (results && scope && (!scope.all || scope.cancelled)) ? undefined : at;

  const toggle = (runId: string, on: boolean): void => {
    setSelected((current) => (on ? [...new Set([...current, runId])] : current.filter((id) => id !== runId)));
  };

  const finish = (collected: FixtureVerifyResult[], total: number): void => {
    const complete = collected.length === total;
    const all = complete && fixtures.length > 0 && total === fixtures.length;
    setScope({ total, all, cancelled: !complete });
    if (!all) return;
    const next = summarizeFixtureResults(collected);
    const previous = readVerify();
    setShift(previous ? diffFixtureStages(previous.summary, next) : null);
    const now = new Date().toISOString();
    setCached(next);
    setAt(now);
    setFresh(true);
    lastFreshAt = now;
    writeVerify({ at: now, summary: next });
  };

  const run = async (targets: string[]): Promise<void> => {
    if (targets.length === 0) return;
    cancelRef.current = false;
    setLoading(true);
    setError(null);
    setCopied(false);
    setResults([]);
    setShift(null);
    setElapsed(0);
    const startedAt = performance.now();
    setProgress({ done: 0, total: targets.length, startedAt });
    let collected: FixtureVerifyResult[] = [];
    try {
      collected = await runVerifyQueue({
        ids: targets,
        verify: (runId) => data.verifyFixture(runId),
        onProgress: (done, total, current) =>
          setProgress({ done, total, ...(current ? { current } : {}), startedAt }),
        onResult: (partial) => setResults([...partial]),
        cancelled: () => cancelRef.current,
      });
    } catch (cause) {
      setError(`验证中断：${errorOf(cause)}`);
    } finally {
      setLoading(false);
      setProgress(null);
    }
    finish(collected, targets.length);
  };

  /** fixture 列表读不到时退回整批命令（没有逐条进度）。 */
  const runBatch = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setCopied(false);
    setResults([]);
    setShift(null);
    try {
      const next = await data.verifyFixtures();
      setResults(next.results);
      const previous = readVerify();
      setShift(previous ? diffFixtureStages(previous.summary, next) : null);
      setScope({ total: next.total, all: true, cancelled: false });
      const now = new Date().toISOString();
      setCached(next);
      setAt(now);
      setFresh(true);
      lastFreshAt = now;
      writeVerify({ at: now, summary: next });
    } catch (cause) {
      setError(errorOf(cause));
    } finally {
      setLoading(false);
    }
  };

  const runAll = (): void => {
    if (fixtures.length > 0) void run(fixtures.map((run) => run.runId));
    else void runBatch();
  };

  const copyMarkdown = async (): Promise<void> => {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(fixtureSummaryMarkdown(summary));
      setCopied(true);
    } catch (cause) {
      setError(`复制失败：${errorOf(cause)}`);
    }
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">回归验证（fixture）</h2>
        <Button size="sm" onClick={runAll} disabled={loading}>
          {loading ? "验证中…" : "运行全部"}
        </Button>
        {fixtures.length > 0 ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={loading || selected.length === 0}
            onClick={() => void run(selected)}
          >
            运行选中（{selected.length}）
          </Button>
        ) : null}
        {loading ? (
          <Button size="sm" variant="ghost" onClick={() => (cancelRef.current = true)}>
            取消
          </Button>
        ) : null}
        {summary ? (
          <Button size="sm" variant="outline" onClick={() => void copyMarkdown()}>
            {copied ? "已复制" : "复制摘要"}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose}>
          关闭
        </Button>
      </div>
      {fixtures.length > 0 ? (
        <details className="my-1 rounded-md border border-border bg-muted/20 px-2 py-1">
          <summary className="cursor-pointer text-[11px] text-muted-foreground">
            选择 fixture（{selected.length}/{fixtures.length}）
          </summary>
          <div className="mt-1 flex max-h-48 flex-col gap-0.5 overflow-auto">
            {fixtures.map((run) => (
              <label key={run.runId} className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                <Checkbox
                  checked={selected.includes(run.runId)}
                  onCheckedChange={(value) => toggle(run.runId, value === true)}
                  className="size-3.5"
                />
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{run.runId.slice(-6)}</span>
                <span className="truncate">{run.question}</span>
              </label>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              className="h-5 px-1 text-[10px]"
              onClick={() => setSelected(fixtures.map((run) => run.runId))}
            >
              全选
            </Button>
            <Button size="sm" variant="ghost" className="h-5 px-1 text-[10px]" onClick={() => setSelected([])}>
              全不选
            </Button>
          </div>
        </details>
      ) : null}
      {progress ? (
        <div className="my-1.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }}
            />
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
            <span className="tabular-nums">
              {progress.done}/{progress.total}
            </span>
            {progress.current ? <span className="font-mono">{progress.current.slice(-8)}</span> : null}
            <span className="tabular-nums">{elapsed.toFixed(1)}s</span>
            <span className="ml-auto">按当前代码逐个现算（每条约 1–6 秒）</span>
          </div>
        </div>
      ) : null}
      {error && <ErrorBox>{error}</ErrorBox>}
      {summary ? (
        <>
          <KvGrid
            rows={[
              ["总数", summary.total],
              ["有变化", summary.changed],
              ["失败", summary.failed],
              ...(scope ? ([["范围", scope.all ? "全部" : scope.cancelled ? `已取消 ${summary.total}/${scope.total}` : `子集 ${summary.total}/${fixtures.length}`]] as Array<[string, string]>) : []),
              ...(shownAt ? ([["验证于", shownAt.replace("T", " ").slice(5, 19)]] as Array<[string, string]>) : []),
            ]}
          />
          {shift ? <ShiftLine shift={shift} /> : null}
          <Tabs defaultValue="stages">
            <TabsList className="mt-2 w-full">
              <TabsTrigger value="stages">按阶段（{aggregates.length}）</TabsTrigger>
              <TabsTrigger value="fixtures">按 fixture（{summary.results.length}）</TabsTrigger>
            </TabsList>
            <TabsContent value="stages">
              <StageAggregateTable aggregates={aggregates} total={summary.total} onOpen={onOpen} />
              <Muted className="mt-2">
                对比冻结时的基线：阶段在多少个 fixture 上变了；点 run 跳对应阶段。确定性阶段变化说明行为随代码改变了。
              </Muted>
            </TabsContent>
            <TabsContent value="fixtures">
              <FixtureTable summary={summary} onOpen={onOpen} />
              <Muted className="mt-2">+ 阶段为新增、- 为移除，其余为 hash 变化；点阶段名直接打开。</Muted>
            </TabsContent>
          </Tabs>
          {scope && !scope.all && !scope.cancelled ? <Muted className="mt-2">子集验证不会覆盖上次记录。</Muted> : null}
          {scope?.cancelled ? <Muted className="mt-2">已取消：结果未保存。</Muted> : null}
          {!loading && !fresh && shownAt ? <Muted className="mt-2">结果是上次验证的，改完代码需要重新验证。</Muted> : null}
        </>
      ) : (
        <Muted className="mt-2">还没有验证记录：点「运行全部」开始。</Muted>
      )}
    </div>
  );
}

function ShiftLine({ shift }: { shift: FixtureShift }) {
  const empty = shift.fixed.length === 0 && shift.appeared.length === 0 && shift.persists.length === 0;
  return (
    <div className="my-1 flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className="text-muted-foreground">相比上次验证</span>
      {empty ? (
        <span className="text-muted-foreground">两次都没有阶段变化</span>
      ) : (
        <>
          {shift.fixed.length > 0 ? <Chip tone="ok" label={`修复 ${shift.fixed.join(" / ")}`} /> : null}
          {shift.appeared.length > 0 ? <Chip tone="warn" label={`新增变化 ${shift.appeared.join(" / ")}`} /> : null}
          {shift.persists.length > 0 ? <Chip tone="muted" label={`仍有变化 ${shift.persists.join(" / ")}`} /> : null}
        </>
      )}
    </div>
  );
}

function Chip({ tone, label }: { tone: "ok" | "warn" | "muted"; label: string }) {
  return (
    <span
      className={cn(
        "rounded-md border px-1.5 py-0.5",
        tone === "ok" && "border-emerald-500/40 bg-emerald-500/10 text-emerald-700",
        tone === "warn" && "border-amber-500/40 bg-amber-500/10 text-amber-700",
        tone === "muted" && "border-border bg-muted/40 text-muted-foreground"
      )}
    >
      {label}
    </span>
  );
}

function StageAggregateTable({
  aggregates,
  total,
  onOpen,
}: {
  aggregates: ReturnType<typeof aggregateFixtureStages>;
  total: number;
  onOpen(runId: string, stageId?: string): void;
}) {
  if (aggregates.length === 0) {
    return (
      <Muted className="mt-2">
        {total === 0 ? "没有验证任何 fixture。" : "所有 fixture 的阶段产物与基线一致。"}
      </Muted>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>stage</TableHead>
          <TableHead>影响面</TableHead>
          <TableHead>类型</TableHead>
          <TableHead>fixture</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {aggregates.map((aggregate) => (
          <TableRow key={aggregate.stageId}>
            <TableCell className="font-mono text-[11px]">{aggregate.stageId}</TableCell>
            <TableCell>
              <div className="flex items-center gap-1.5">
                <span className="w-10 shrink-0 text-[11px] tabular-nums">
                  {aggregate.fixtures}/{aggregate.total}
                </span>
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-amber-500"
                    style={{ width: `${Math.max(4, (aggregate.fixtures / Math.max(1, aggregate.total)) * 100)}%` }}
                  />
                </span>
              </div>
            </TableCell>
            <TableCell className="text-[11px] text-muted-foreground">
              {[
                aggregate.changed > 0 ? `${aggregate.changed} hash` : "",
                aggregate.added > 0 ? `${aggregate.added} 新增` : "",
                aggregate.removed > 0 ? `${aggregate.removed} 移除` : "",
              ]
                .filter(Boolean)
                .join(" / ")}
            </TableCell>
            <TableCell>
              <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                {aggregate.details.slice(0, 5).map((detail) => (
                  <button
                    key={detail.runId}
                    className="font-mono text-[10.5px] text-muted-foreground hover:text-foreground hover:underline"
                    title={detail.question}
                    onClick={() => onOpen(detail.runId, aggregate.stageId)}
                  >
                    {detail.runId.slice(-6)}
                  </button>
                ))}
                {aggregate.details.length > 5 ? (
                  <span className="text-[10.5px] text-muted-foreground">+{aggregate.details.length - 5}</span>
                ) : null}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function FixtureTable({ summary, onOpen }: { summary: FixtureVerifySummary; onOpen(runId: string, stageId?: string): void }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>run</TableHead>
          <TableHead>问题</TableHead>
          <TableHead>状态</TableHead>
          <TableHead>变化阶段</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {summary.results.map((result) => (
          <TableRow key={result.runId} className={cn(!result.ok && "bg-destructive/5")}>
            <TableCell>
              <button className="font-mono text-[11px] hover:underline" onClick={() => onOpen(result.runId)}>
                {result.runId.slice(-8)}
              </button>
            </TableCell>
            <TableCell className="max-w-72 truncate" title={result.question}>
              {result.question}
            </TableCell>
            <TableCell className={cn(result.ok ? "text-emerald-700" : "text-destructive")}>
              {result.ok ? "通过" : `失败（${result.failedStageId ?? "?"}）`}
            </TableCell>
            <TableCell className="max-w-[420px] text-[11px] text-muted-foreground">
              {result.changed.length === 0 ? (
                "无"
              ) : (
                <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                  {result.changed.map((stage) => (
                    <button
                      key={stage.stageId}
                      className="hover:text-foreground hover:underline"
                      onClick={() => onOpen(result.runId, stage.stageId)}
                    >
                      {stage.kind === "added"
                        ? `+${stage.stageId}`
                        : stage.kind === "removed"
                          ? `-${stage.stageId}`
                          : `${stage.stageId} ${stage.before ?? "-"}→${stage.after ?? "-"}`}
                    </button>
                  ))}
                </span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
