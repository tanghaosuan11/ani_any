import { describe, expect, it } from "vitest";
import type { ArtifactEnvelope, ArtifactRef } from "@aniany/contracts";
import { InMemoryArtifactStore } from "@aniany/pipeline";
import type { GraphStageRun } from "@aniany/debug-contracts";
import { buildGraph, traceNode } from "@aniany/debug-core";

const STAGE_KINDS: Record<string, string> = {
  composition: "scene-representation",
  direction: "direction-plan",
  "content-model": "content-model",
  knowledge: "knowledge-pack",
  source: "source-bundle",
};

async function setup(payloads: Record<string, unknown>): Promise<{
  graph: ReturnType<typeof buildGraph>;
  read: (ref: ArtifactRef) => Promise<ArtifactEnvelope<unknown>>;
}> {
  const store = new InMemoryArtifactStore();
  const stageRuns: GraphStageRun[] = [];
  for (const [stageId, payload] of Object.entries(payloads)) {
    const envelope: ArtifactEnvelope<unknown> = {
      kind: STAGE_KINDS[stageId] ?? stageId,
      schemaVersion: "1",
      producer: { stageId, contractVersion: "1", implementationVersion: "1", runId: "run", stageRunId: `${stageId}-run` },
      inputRefs: [],
      payload,
      diagnostics: [],
    };
    const ref = await store.put(envelope);
    stageRuns.push({
      stageId,
      stageRunId: `${stageId}-run`,
      status: "succeeded",
      contractVersion: "1",
      inputRefs: [],
      outputRef: ref,
      attempts: 1,
      repairs: 0,
      startedAt: "2026-11-16T00:00:00.000Z",
    });
  }
  const graph = buildGraph({ runId: "run", status: "completed", stageRuns });
  return { graph, read: (ref) => store.read(ref) };
}

const payloads = {
  composition: {
    nodeBindings: [{ nodeId: "n-beat-1", semanticRef: "c-sunlight", beatId: "b1" }],
  },
  direction: {
    scenes: [{ beats: [{ id: "b1", contentStepRef: "step-1", narration: { text: "旁白" } }] }],
  },
  "content-model": {
    steps: [{ id: "step-1", kind: "derivation", description: "推导" }],
    entities: [{ id: "c-sunlight", kind: "concept", label: "太阳光" }],
    relations: [],
  },
  knowledge: {
    claims: [{ id: "c-sunlight", text: "主张", verification: "verified", confidence: "high", evidenceRefs: ["s1"] }],
  },
  source: {
    request: { question: "为什么" },
    spans: [{ id: "s1", kind: "text", text: "原文" }],
  },
};

describe("节点溯源路径", () => {
  it("composition 绑定定位到 nodeBindings[0]", async () => {
    const { graph, read } = await setup(payloads);
    const trace = await traceNode(graph, read, "scene-1:n-beat-1");
    expect(trace.steps.find((step) => step.stage === "composition")?.path).toBe("nodeBindings[0]");
  });

  it("direction 定位到 scenes[0].beats[0]", async () => {
    const { graph, read } = await setup(payloads);
    const trace = await traceNode(graph, read, "scene-1:n-beat-1");
    expect(trace.steps.find((step) => step.stage === "direction")?.path).toBe("scenes[0].beats[0]");
  });

  it("content-model 步骤与实体各带路径", async () => {
    const { graph, read } = await setup(payloads);
    const trace = await traceNode(graph, read, "scene-1:n-beat-1");
    const paths = trace.steps.filter((step) => step.stage === "content-model").map((step) => step.path);
    expect(paths).toEqual(["steps[0]", "entities[0]"]);
  });

  it("knowledge 主张定位到 claims[0]", async () => {
    const { graph, read } = await setup(payloads);
    const trace = await traceNode(graph, read, "scene-1:n-beat-1");
    expect(trace.steps.find((step) => step.stage === "knowledge")?.path).toBe("claims[0]");
  });

  it("source 证据定位到 spans[0]", async () => {
    const { graph, read } = await setup(payloads);
    const trace = await traceNode(graph, read, "scene-1:n-beat-1");
    expect(trace.steps.find((step) => step.stage === "source" && step.path)?.path).toBe("spans[0]");
  });
});
