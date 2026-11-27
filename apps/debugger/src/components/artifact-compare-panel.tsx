import { useEffect, useState } from "react";
import type { ArtifactDiffResult } from "@aniany/debug-contracts";
import type { RunDetail, RunSummary } from "../types";
import { data, type SourceKind } from "../data/client";
import { errorOf } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChangeTable } from "./change-table";
import { ErrorBox, KvGrid, Muted, SectionTitle } from "./common";

/** 任意两个阶段产物的对比：跨 run 各选一次，走 artifact.diff。 */
export function ArtifactComparePanel({
  current,
  runs,
  source,
  initialStageId,
}: {
  current: RunDetail;
  runs: readonly RunSummary[];
  source?: SourceKind;
  initialStageId?: string;
}) {
  const [aRun, setARun] = useState(current.runId);
  const [bRun, setBRun] = useState(runs.find((run) => run.runId !== current.runId)?.runId ?? current.runId);
  const [aStage, setAStage] = useState(initialStageId ?? "compile");
  const [bStage, setBStage] = useState(initialStageId ?? "compile");
  const [stages, setStages] = useState<Record<string, string[]>>({});
  const [diff, setDiff] = useState<ArtifactDiffResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    for (const runId of [aRun, bRun]) {
      if (!runId || stages[runId]) continue;
      void data
        .openRun(runId, false, source)
        .then((detail) => {
          if (cancelled) return;
          const ids = detail.manifest.stageRuns.map((run) => run.stageId);
          setStages((prev) => ({ ...prev, [runId]: ids }));
        })
        .catch((cause: unknown) => {
          if (!cancelled) setError(`读取 ${runId.slice(-8)} 的阶段失败：${errorOf(cause)}`);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [aRun, bRun, stages, source]);

  useEffect(() => {
    const a = stages[aRun];
    if (a && a.length > 0 && !a.includes(aStage)) {
      const fallback = a.includes("compile") ? "compile" : a[0];
      if (fallback) setAStage(fallback);
    }
    const b = stages[bRun];
    if (b && b.length > 0 && !b.includes(bStage)) {
      const fallback = b.includes("compile") ? "compile" : b[0];
      if (fallback) setBStage(fallback);
    }
  }, [stages, aRun, bRun, aStage, bStage]);

  const compare = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [a, b] = await Promise.all([
        data.openStage(aRun, aStage, false, source),
        data.openStage(bRun, bStage, false, source),
      ]);
      if (!a.ref) throw new Error(`${aStage} 没有产物`);
      if (!b.ref) throw new Error(`${bStage} 没有产物`);
      setDiff(await data.artifactDiff({ aRunId: aRun, aRef: a.ref, bRunId: bRun, bRef: b.ref }));
    } catch (cause) {
      setDiff(null);
      setError(`对比失败：${errorOf(cause)}`);
    } finally {
      setLoading(false);
    }
  };

  const runOptions = runs.some((run) => run.runId === current.runId) ? runs : [currentSummary(current), ...runs];

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">产物对比</h2>
        <span className="text-[11px] text-muted-foreground">任意两个阶段（可跨 run）做叶子级 diff</span>
        <Button size="sm" className="ml-auto" onClick={() => void compare()} disabled={loading}>
          {loading ? "对比中…" : "对比"}
        </Button>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        <SideEditor
          label="A"
          runs={runOptions}
          runId={aRun}
          stageId={aStage}
          stages={stages[aRun] ?? []}
          onRun={(runId) => {
            setARun(runId);
            setAStage("compile");
            setDiff(null);
          }}
          onStage={setAStage}
        />
        <SideEditor
          label="B"
          runs={runOptions}
          runId={bRun}
          stageId={bStage}
          stages={stages[bRun] ?? []}
          onRun={(runId) => {
            setBRun(runId);
            setBStage("compile");
            setDiff(null);
          }}
          onStage={setBStage}
        />
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {diff ? (
        <>
          <KvGrid
            rows={[
              ["A", `${aRun.slice(-8)} / ${aStage}`],
              ["B", `${bRun.slice(-8)} / ${bStage}`],
            ]}
          />
          <SectionTitle>变化（{diff.changes.length}）</SectionTitle>
          <ChangeTable changes={diff.changes} />
        </>
      ) : (
        <Muted className="mt-2">选好两边后点「对比」；默认是 compile ↔ compile。</Muted>
      )}
    </div>
  );
}

function currentSummary(current: RunDetail): RunSummary {
  return {
    runId: current.runId,
    question: current.meta?.question ?? "",
    status: current.manifest.status,
    source: current.meta?.source ?? "run",
    createdAt: current.meta?.createdAt ?? "",
  };
}

function SideEditor({
  label,
  runs,
  runId,
  stageId,
  stages,
  onRun,
  onStage,
}: {
  label: string;
  runs: readonly RunSummary[];
  runId: string;
  stageId: string;
  stages: readonly string[];
  onRun(runId: string): void;
  onStage(stageId: string): void;
}) {
  return (
    <div className="rounded-md border border-border bg-muted/20 p-2">
      <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="rounded bg-card px-1 font-mono">{label}</span>
        <span className="truncate" title={runs.find((run) => run.runId === runId)?.question}>
          {runs.find((run) => run.runId === runId)?.question ?? ""}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <Select value={runId} onValueChange={onRun}>
          <SelectTrigger size="sm" className="w-full">
            <SelectValue placeholder="选择运行" />
          </SelectTrigger>
          <SelectContent>
            {runs.map((run) => (
              <SelectItem key={run.runId} value={run.runId}>
                {run.runId.slice(-8)} — {run.question.slice(0, 28)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={stageId} onValueChange={onStage}>
          <SelectTrigger size="sm" className="w-full">
            <SelectValue placeholder="选择阶段" />
          </SelectTrigger>
          <SelectContent>
            {stages.map((stage) => (
              <SelectItem key={stage} value={stage}>
                {stage}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
