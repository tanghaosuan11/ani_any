import type { ArtifactEnvelope, ArtifactRef } from "@aniany/contracts";
import type { ArtifactGraph, TraceContext, TraceResult, TraceStep } from "@aniany/debug-contracts";
import { adapterFor } from "./adapters";

/**
 * 语义链顺序：从终端产物回溯到源头。
 * 链路本身由图上的 stage 是否存在决定；这里只给「先看哪一层」的领域顺序。
 * 新增领域时把它的阶段插到合适位置（例如 derivation 在 knowledge 之后）。
 */
const TRACE_ORDER = ["compile", "composition", "direction", "content-model", "knowledge", "source", "derivation"];

export async function traceNode(
  graph: ArtifactGraph,
  read: (ref: ArtifactRef) => Promise<ArtifactEnvelope<unknown>>,
  nodeId: string
): Promise<TraceResult> {
  const steps: TraceStep[] = [];
  let ctx: TraceContext = { nodeId };

  for (const stageId of TRACE_ORDER) {
    const node = graph.byStage.get(stageId);
    if (!node) continue;
    const adapter = adapterFor(node.ref.kind);
    if (!adapter?.trace) continue;
    let envelope: ArtifactEnvelope<unknown>;
    try {
      envelope = await read(node.ref);
    } catch {
      continue;
    }
    const contributions = adapter.trace(envelope.payload, ctx) ?? [];
    for (const contribution of contributions) {
      if (!contribution.silent) {
        steps.push({ stage: stageId, text: contribution.text, ...(contribution.path ? { path: contribution.path } : {}) });
      }
      if (contribution.next) ctx = { ...ctx, ...contribution.next };
    }
  }

  return { nodeId, found: steps.length > 0, steps };
}
