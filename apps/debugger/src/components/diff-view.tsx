import { useEffect, useState } from "react";
import { data } from "../data/client";
import type { DiffResult, RunDetail, RunSummary, VisualDiffResult } from "../types";
import { errorOf } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorBox, KvGrid, Muted, SectionTitle } from "./common";
import { PayloadDiff } from "./payload-diff";

export function DiffView({ current, runs, time }: { current: RunDetail; runs: readonly RunSummary[]; time?: number }) {
  const others = runs.filter((run) => run.runId !== current.runId);
  const [other, setOther] = useState(others[0]?.runId ?? "");
  const [diff, setDiff] = useState<DiffResult | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [at, setAt] = useState("");
  const [visual, setVisual] = useState<VisualDiffResult | null>(null);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  const compare = (target: string): void => {
    if (!target) return;
    setComparing(true);
    setDiffError(null);
    void data.diff(current.runId, target)
      .then(setDiff)
      .catch((error: unknown) => setDiffError(errorOf(error)))
      .finally(() => setComparing(false));
  };

  const compareVisual = (): void => {
    if (!other) return;
    setRendering(true);
    setVisualError(null);
    void data.visualDiff({ a: current.runId, b: other, ...(at.trim() ? { at: at.trim() } : {}) })
      .then(setVisual)
      .catch((error: unknown) => setVisualError(errorOf(error)))
      .finally(() => setRendering(false));
  };

  // 与原行为一致：打开对比页时若已有可选项，自动比较一次。
  useEffect(() => {
    if (other) compare(other);
  }, []);

  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold">对比运行</h2>
      <KvGrid rows={[["当前", current.runId]]} />
      <div className="my-2 flex items-center gap-2">
        <Select value={other} onValueChange={setOther}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="选择另一条运行" />
          </SelectTrigger>
          <SelectContent>
            {others.map((run) => (
              <SelectItem key={run.runId} value={run.runId}>
                {run.runId} — {run.question.slice(0, 40)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" onClick={() => compare(other)} disabled={!other || comparing}>
          比较
        </Button>
      </div>
      {comparing && <Muted>比较中…</Muted>}
      {diffError && <ErrorBox>{`比较失败：${diffError}`}</ErrorBox>}
      {diff && !comparing && (
        <>
          <DiffResultView diff={diff} />
          <PayloadDiff
            a={current.runId}
            b={other}
            stages={diff.stages.map((stage) => ({
              stageId: stage.stageId,
              changed: (stage.before ?? "") !== (stage.after ?? "") || stage.beforeStatus !== stage.afterStatus,
            }))}
          />
        </>
      )}

      <div className="my-2 flex items-center gap-2">
        <Input type="number" min={0} step={100} placeholder="时间 ms（缺省 60%）" value={at} onChange={(event) => setAt(event.target.value)} />
        {time !== undefined ? (
          <Button size="sm" variant="outline" onClick={() => setAt(String(Math.round(time)))} title="用当前播放头的时间">
            用当前播放头
          </Button>
        ) : null}
        <Button size="sm" variant="secondary" onClick={compareVisual} disabled={!other || rendering}>
          视觉 diff
        </Button>
      </div>
      {rendering && <Muted>渲染中…（首次会启动浏览器）</Muted>}
      {visualError && <ErrorBox>{`视觉 diff 失败：${visualError}`}</ErrorBox>}
      {visual && !rendering && <VisualDiffView result={visual} />}
    </div>
  );
}

function DiffResultView({ diff }: { diff: DiffResult }) {
  let changed = 0;
  const rows = diff.stages.map((stage) => {
    const before = stage.before?.slice(0, 10) ?? "-";
    const after = stage.after?.slice(0, 10) ?? "-";
    const status = `${stage.beforeStatus ?? "-"} → ${stage.afterStatus ?? "-"}`;
    const isChanged = before !== after || stage.beforeStatus !== stage.afterStatus;
    if (isChanged) changed++;
    return { stage, before, after, status, isChanged };
  });
  return (
    <div>
      <SectionTitle>
        阶段变化（{changed} / {diff.stages.length}）
      </SectionTitle>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>stage</TableHead>
            <TableHead>before</TableHead>
            <TableHead>after</TableHead>
            <TableHead>status</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.stage.stageId}>
              <TableCell className="font-mono text-xs">{row.stage.stageId}</TableCell>
              <TableCell className="font-mono text-xs">{row.before}</TableCell>
              <TableCell className="font-mono text-xs">{row.after}</TableCell>
              <TableCell className="text-xs">{row.status}</TableCell>
              <TableCell className={row.isChanged ? "text-amber-700" : "text-muted-foreground"}>{row.isChanged ? "变化" : "="}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function VisualDiffView({ result }: { result: VisualDiffResult }) {
  if (!result.ok) return <ErrorBox>{result.error}</ErrorBox>;
  return (
    <div>
      <SectionTitle>
        像素差异 {result.changed} / {result.total}（{(result.ratio * 100).toFixed(2)}%）· {result.width}×{result.height}
      </SectionTitle>
      <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-2.5">
        {(
          [
            ["before", result.before],
            ["after", result.after],
            ["diff", result.diff],
          ] as const
        ).map(([label, src]) => (
          <figure key={label} className="m-0 rounded-md border bg-muted/50 p-1.5">
            <img src={src} alt={label} className="block w-full rounded" />
            <figcaption className="mt-1.5 text-[11px] text-muted-foreground">{label}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
