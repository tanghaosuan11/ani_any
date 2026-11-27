import { useState } from "react";
import type { Paint } from "@aniany/contracts";
import { buildFrame, type PlaybackEngine } from "@aniany/runtime";
import { data } from "../data/client";
import type { SourceKind } from "../data/client";
import { ancestorsOf, nodeId, type NodeEntry } from "@aniany/debug-core";
import type { TraceResult } from "../types";
import { errorOf } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorBox, KvGrid, Muted } from "./common";

// 选中节点的详情：身份、所在位置、当前状态、参与的时间轴条目、动作。
export function NodeDetail({
  engine,
  entries,
  entry,
  runId,
  seek,
  source,
  onJump,
}: {
  engine: PlaybackEngine;
  entries: readonly NodeEntry[];
  entry: NodeEntry;
  runId: string;
  seek(time: number): void;
  source?: SourceKind;
  onJump?(stageId: string, path: string): void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const id = nodeId(entry.node);
  const shape = entry.node.kind === "leaf" ? entry.node.shape.kind : entry.node.kind;
  const state = engine.state();
  const frame = buildFrame(engine);
  const own = id ? frame.nodes.get(id) : undefined;
  const opacity = id ? state.effectiveOpacities.get(id) : undefined;
  const rows: Array<[string, string | number]> = [
    ["path", entry.path],
    ["depth", entry.depth],
    ["parent", entry.parentId ?? "-"],
    ["opacity", opacity === undefined ? "-" : opacity.toFixed(2)],
  ];
  if (own?.draw !== undefined) rows.push(["draw", own.draw.toFixed(3)]);
  if (own?.dashOffset !== undefined) rows.push(["dashOffset", own.dashOffset.toFixed(2)]);
  if (own?.highlight) rows.push(["highlight", own.highlight]);
  const paint = entry.node.kind === "leaf" ? entry.node.paint.map(describePaint).join("，") : "";
  if (paint) rows.push(["paint", paint]);

  const chain = ancestorsOf(entries, entry.path)
    .map((ancestor) => nodeId(ancestor.node) ?? `#${ancestor.path}`)
    .join(" › ");

  const related = id ? engine.document.timeline.filter((item) => "nodeId" in item && item.nodeId === id) : [];
  const timed: Array<{ kind: string; at: number; duration?: number }> = [];
  const otherKinds: string[] = [];
  for (const item of related) {
    if ("at" in item && typeof item.at === "number") {
      timed.push({
        kind: item.kind,
        at: item.at,
        ...("duration" in item && typeof item.duration === "number" ? { duration: item.duration } : {}),
      });
    } else {
      otherKinds.push(item.kind);
    }
  }
  const first = timed.reduce<number | undefined>((min, item) => (min === undefined || item.at < min ? item.at : min), undefined);

  return (
    <div className="rounded-lg border border-border bg-card p-2.5">
      <div className="mb-2 flex items-center gap-2">
        <span className="truncate font-mono text-[12.5px] font-medium text-foreground">{id ?? "(匿名节点)"}</span>
        <span className="rounded-full border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{shape}</span>
        <div className="ml-auto flex items-center gap-0.5">
          {id ? (
            <Button variant="ghost" size="sm" className="h-5 px-1 text-[10px]" onClick={() => void copyText(id, setCopied, "id")}>
              {copied === "id" ? "已复制" : "复制 id"}
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" className="h-5 px-1 text-[10px]" onClick={() => void copyText(JSON.stringify(entry.node, null, 2), setCopied, "json")}>
            {copied === "json" ? "已复制" : "复制 JSON"}
          </Button>
        </div>
      </div>
      <KvGrid rows={rows} />
      <Muted className="mt-1">{chain ? `祖先：${chain}` : "祖先：根节点"}</Muted>
      {!id && <Muted className="mt-1">匿名节点没有 id：能看布局框，但不能溯源/按时间轴定位。</Muted>}
      {id && (
        <>
          <Muted className="mt-1.5">时间轴条目（{related.length}）</Muted>
          {related.length > 0 && (
            <div className="my-1.5 flex flex-wrap gap-1.5">
              {timed.map((item, index) => (
                <Button key={index} variant="outline" size="sm" className="h-auto px-1.5 py-0.5 font-mono text-[11px]" onClick={() => seek(item.at)}>
                  {item.kind} @ {(item.at / 1000).toFixed(2)}s{item.duration === undefined ? "" : ` +${item.duration}ms`}
                </Button>
              ))}
              {otherKinds.length > 0 && <Muted>{otherKinds.join("，")}（关键帧轨道）</Muted>}
            </div>
          )}
          <div className="flex items-center gap-2">
            {first !== undefined && (
              <Button variant="secondary" size="sm" onClick={() => seek(first)}>
                跳到首次出现（{(first / 1000).toFixed(2)}s）
              </Button>
            )}
            <NodeTrace runId={runId} nodeId={id} {...(source ? { source } : {})} {...(onJump ? { onJump } : {})} />
          </div>
        </>
      )}
    </div>
  );
}

async function copyText(text: string, setCopied: (value: string | null) => void, key: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    window.setTimeout(() => setCopied(null), 1500);
  } catch {
    setCopied(null);
  }
}

function describePaint(paint: Paint): string {
  const width = "width" in paint && paint.width ? ` ${paint.width}px` : "";
  return `${paint.kind}:${paint.token}${width}`;
}

function NodeTrace({
  runId,
  nodeId: id,
  source,
  onJump,
}: {
  runId: string;
  nodeId: string;
  source?: SourceKind;
  onJump?(stageId: string, path: string): void;
}) {
  const [trace, setTrace] = useState<TraceResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = (): void => {
    setLoading(true);
    setError(null);
    void data.trace(runId, id, false, source)
      .then(setTrace)
      .catch((cause: unknown) => setError(errorOf(cause)))
      .finally(() => setLoading(false));
  };

  return (
    <div className="w-full">
      <Button variant="secondary" size="sm" onClick={show} disabled={loading}>
        溯源
      </Button>
      {loading && <Muted className="mt-1.5">溯源 {id}…</Muted>}
      {error && <ErrorBox>{`溯源失败：${error}`}</ErrorBox>}
      {trace && !loading && (
        <div className="mt-1.5">
          <h3 className="mb-1.5 text-[12px] font-semibold text-foreground">溯源 · {trace.nodeId}</h3>
          {trace.error && <ErrorBox>{trace.error}</ErrorBox>}
          {!trace.found && <Muted>没有找到这个节点的绑定；请确认节点 id 属于 compile 产物。</Muted>}
          {trace.steps.map((step, index) => {
            const jumpable = Boolean(step.path && onJump);
            return (
              <div key={index} className="flex items-baseline gap-2 border-b py-1 text-xs">
                {jumpable ? (
                  <button
                    className="w-26 min-w-26 shrink-0 text-left font-mono text-[10.5px] uppercase tracking-wide text-sky-700 underline decoration-dotted underline-offset-2 hover:text-sky-900"
                    title="跳到该阶段的对应字段"
                    onClick={() => onJump!(step.stage, step.path!)}
                  >
                    {step.stage}
                  </button>
                ) : (
                  <span className="w-26 min-w-26 shrink-0 font-mono text-[10.5px] uppercase tracking-wide text-sky-700">{step.stage}</span>
                )}
                <span>{step.text}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
