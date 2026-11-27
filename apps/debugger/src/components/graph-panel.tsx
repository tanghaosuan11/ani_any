import { useEffect, useMemo, useState } from "react";
import type { ArtifactGraphView, ArtifactNode } from "@aniany/debug-contracts";
import { data } from "../data/client";
import type { SourceKind } from "../data/client";
import { errorOf, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorBox, Muted, SectionTitle } from "./common";

/**
 * 产物图：阶段节点 + 依赖边 + 状态。
 * 图只来自 manifest 投影（不含 payload），点节点跳到对应阶段。
 */
export function GraphPanel({
  runId,
  source,
  onOpen,
  onError,
}: {
  runId: string;
  source?: SourceKind;
  onOpen(stageId: string): void;
  onError(message: string): void;
}) {
  const [graph, setGraph] = useState<ArtifactGraphView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    data
      .graph(runId, source)
      .then((next) => {
        if (!cancelled) {
          setGraph(next);
          setError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(errorOf(cause));
          onError(`读取产物图失败：${errorOf(cause)}`);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [runId, source, onError]);

  const producerOfHash = useMemo(() => {
    const map = new Map<string, ArtifactNode>();
    for (const node of Object.values(graph?.nodes ?? {})) map.set(node.ref.contentHash, node);
    return map;
  }, [graph]);

  if (loading) return <Muted>读取产物图…</Muted>;
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!graph) return <Muted>没有图数据。</Muted>;

  const nodes = Object.entries(graph.byStage)
    .map(([stageId, node]) => ({ stageId, node }))
    .sort((a, b) => stageOrder(a.stageId) - stageOrder(b.stageId));
  const failed = new Set(graph.failures.map((failure) => failure.stageId));

  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold">产物图（{nodes.length} 个阶段）</h2>
      <div className="flex flex-col gap-1.5">
        {nodes.map(({ stageId, node }) => {
          const consumers = node.consumedBy.map((consumer) => consumer.stageId);
          const inputs = node.inputRefs
            .map((ref) => producerOfHash.get(ref.contentHash)?.stageId)
            .filter((id): id is string => Boolean(id));
          return (
            <div
              key={stageId}
              className={cn(
                "rounded-lg border bg-card p-2.5 text-xs",
                failed.has(stageId) ? "border-destructive/50" : "border-border"
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="link" className="h-auto p-0 font-mono text-[12px]" onClick={() => onOpen(stageId)}>
                  {stageId}
                </Button>
                <span className="rounded-full border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">{node.ref.kind}</span>
                <span className="font-mono text-[10.5px] text-muted-foreground">#{node.ref.contentHash.slice(0, 8)}</span>
                <span className="ml-auto text-[10.5px] text-muted-foreground">{node.producer.contractVersion}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[10.5px] text-muted-foreground">
                <span>输入：{inputs.length > 0 ? inputs.join(" / ") : "无"}</span>
                <span>下游：{consumers.length > 0 ? consumers.join(" / ") : "无"}</span>
                {node.ref.schemaVersion && <span>schema：{node.ref.schemaVersion}</span>}
              </div>
            </div>
          );
        })}
      </div>
      {graph.failures.length > 0 && (
        <>
          <SectionTitle>失败</SectionTitle>
          <ul className="list-disc pl-5 text-xs leading-6 text-destructive">
            {graph.failures.map((failure) => (
              <li key={failure.stageId}>
                {failure.stageId}：{failure.failure.message}
              </li>
            ))}
          </ul>
        </>
      )}
      <Muted className="mt-2">图只投影 manifest 的 refs/status，不读产物；点阶段名打开详情。</Muted>
    </div>
  );
}

const STAGE_ORDER = [
  "source",
  "knowledge",
  "derivation",
  "content-model",
  "figure-plan",
  "scenario",
  "flow-plan",
  "direction",
  "composition",
  "compile",
  "coverage",
  "verification",
];

function stageOrder(stageId: string): number {
  const index = STAGE_ORDER.indexOf(stageId);
  return index >= 0 ? index : STAGE_ORDER.length + 1;
}
