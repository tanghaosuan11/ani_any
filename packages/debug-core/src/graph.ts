import type { ArtifactGraph, ArtifactNode, GraphInput } from "@aniany/debug-contracts";
import type { ArtifactGraphView } from "@aniany/debug-contracts";

/** 从 manifest 投影出产物图：只读 refs/status，不读 payload。 */
export function buildGraph(input: GraphInput): ArtifactGraph {
  const nodes = new Map<string, ArtifactNode>();
  const byStage = new Map<string, ArtifactNode>();

  for (const run of input.stageRuns) {
    if (!run.outputRef) continue;
    const node: ArtifactNode = {
      ref: run.outputRef,
      stageId: run.stageId,
      producer: {
        stageId: run.stageId,
        contractVersion: run.contractVersion,
        implementationVersion: run.implementationVersion ?? "-",
        runId: input.runId,
        stageRunId: run.stageRunId,
      },
      inputRefs: run.inputRefs,
      producedBy: {
        runId: input.runId,
        stageRunId: run.stageRunId,
        at: run.startedAt,
        ...(run.completedAt ? { completedAt: run.completedAt } : {}),
      },
      consumedBy: [],
    };
    nodes.set(run.outputRef.contentHash, node);
    byStage.set(run.stageId, node);
  }

  for (const node of nodes.values()) {
    for (const ref of node.inputRefs) {
      const producer = nodes.get(ref.contentHash);
      if (!producer) continue;
      if (!producer.consumedBy.some((consumer) => consumer.stageId === node.stageId)) {
        producer.consumedBy.push({ runId: input.runId, stageId: node.stageId });
      }
    }
  }

  return {
    runId: input.runId,
    status: input.status,
    nodes,
    byStage,
    stageRuns: input.stageRuns,
    failures: input.stageRuns
      .filter((run) => run.failure)
      .map((run) => ({ stageId: run.stageId, failure: run.failure! })),
  };
}

export function graphToView(graph: ArtifactGraph): ArtifactGraphView {
  return {
    runId: graph.runId,
    status: graph.status,
    nodes: Object.fromEntries(graph.nodes),
    byStage: Object.fromEntries(graph.byStage),
    stageRuns: graph.stageRuns,
    failures: graph.failures,
  };
}

export function graphFromView(view: ArtifactGraphView): ArtifactGraph {
  return {
    runId: view.runId,
    status: view.status,
    nodes: new Map(Object.entries(view.nodes)),
    byStage: new Map(Object.entries(view.byStage)),
    stageRuns: view.stageRuns,
    failures: view.failures,
  };
}
