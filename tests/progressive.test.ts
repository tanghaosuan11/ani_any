import { describe, expect, it } from "vitest";
import type { CompiledArtifact, SceneRepresentation } from "@aniany/contracts";
import { ScriptedChatModel } from "@aniany/models";
import { InMemoryArtifactStore, InMemoryCacheStore, InMemoryRunStore, type PipelineRunManifest, type PipelineRuntime, type RunStore } from "@aniany/pipeline";
import { createAuthoringWorkflow } from "@aniany/workflow";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { PlaybackEngine } from "@aniany/runtime";
import { mapTimeAcrossVersions } from "../apps/player-web/src/chapters";
import { makeGeneralCapabilities, makeGeneralComponents } from "@aniany/domains/profiles";
import { runProgressive } from "../scripts/lib/progressive";
import { replayWorkflow } from "../scripts/lib/live-run";
import type { RunMeta } from "../scripts/lib/run-history";

const extraction = {
  conclusion: { answer: "再审应另行组成合议庭", explanation: ["原审判人员不得参与再审"], confidence: "high" },
  concepts: [],
  claims: [{ id: "k1", text: "再审应另行组成合议庭", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" }],
  relations: [],
  uncertainties: [],
  frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard" },
};

const panel = {
  panels: [
    {
      stepRef: "step-reason-1",
      columns: [{ id: "c1", title: "原审", entities: ["old"] }, { id: "c2", title: "再审", entities: ["new"] }],
      entities: [{ id: "old", kind: "group", label: "原合议庭" }, { id: "new", kind: "group", label: "新合议庭" }],
      relations: [{ id: "r", from: "old", to: "new", label: "另行组成" }],
      reveal: [["old"], ["new", "r"]],
    },
  ],
};

class RecordingRunStore implements RunStore {
  readonly statuses: string[] = [];
  constructor(private readonly inner = new InMemoryRunStore()) {}
  async save(manifest: PipelineRunManifest): Promise<void> {
    this.statuses.push(manifest.status);
    await this.inner.save(manifest);
  }
  async load(runId: string): Promise<PipelineRunManifest | undefined> {
    return this.inner.load(runId);
  }
}

function setup() {
  let knowledgeCalls = 0;
  const chat = new ScriptedChatModel("fake", () => (knowledgeCalls++, extraction));
  const scenario = new ScriptedChatModel("fake-scenario", () => panel);
  const components = makeGeneralComponents();
  const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
    chat,
    scenarioModel: scenario,
    components,
    capabilitySnapshot: makeGeneralCapabilities(),
    compileSettings: { themePreset: "classroom", measurerProfile: FONT_METRICS_PROFILE, layoutEngine: { id: "stack", version: "1" }, components, limits: {}, viewport: { width: 1920, height: 1080 } },
  });
  const runtime: PipelineRuntime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
  return { workflow, runtime, calls: () => knowledgeCalls };
}

const scenarioNodes = (representation: SceneRepresentation) => representation.document.scenes.flatMap((scene) => scene.nodes).filter((node) => node.componentType === "scenario").length;

describe("先播后补（渐进生成）", () => {
  it("首趟先交付，补全只跑增强阶段", async () => {
    const { workflow, runtime, calls } = setup();
    const delivered: string[] = [];
    const { first, final } = await runProgressive(runtime, workflow, {
      seed: { question: "关于再审，下列说法正确的是？", language: "zh" },
      runId: "r1",
      deferred: new Set(["scenario"]),
      onFirst: (result) => void delivered.push(result.manifest.status),
    });

    expect(delivered).toEqual(["completed"]);
    expect(first.manifest.stageRuns.some((run) => run.stageId === "scenario")).toBe(false);
    expect(final?.manifest.status).toBe("completed");
    expect(final?.manifest.stageRuns.find((run) => run.stageId === "scenario")?.status).toBe("succeeded");
    // 知识抽取只调用一次模型；补全时它与导演都是复用的。
    expect(calls()).toBe(1);
    const reused = new Map(final!.manifest.stageRuns.map((run) => [run.stageId, run.skipReason]));
    expect(reused.get("knowledge")).toBe("resume");
    expect(reused.get("direction")).toBe("resume");

    const read = async <T>(result: typeof first, stageId: string) => (await runtime.store.read(result.outputs[stageId]!)).payload as T;
    expect(scenarioNodes(await read<SceneRepresentation>(first, "composition"))).toBe(0);
    expect(scenarioNodes(await read<SceneRepresentation>(final!, "composition"))).toBeGreaterThan(0);
    const before = await read<CompiledArtifact>(first, "compile");
    const after = await read<CompiledArtifact>(final!, "compile");
    expect(before.ok && after.ok).toBe(true);
    // 增强会加长有浮层的分镜（等分批出现），时间轴可能变长；播放器换版本时按分镜对位，而不是按绝对时刻。
    const engines = [new PlaybackEngine(before.playable), new PlaybackEngine(after.playable)] as const;
    expect(engines[1].duration).toBeGreaterThanOrEqual(engines[0].duration);
    const lastBeatStart = (engine: PlaybackEngine) => Math.max(...engine.document.timeline.filter((e) => e.kind === "narration").map((e) => e.at));
    expect(mapTimeAcrossVersions(engines[0], engines[1], lastBeatStart(engines[0]))).toBe(lastBeatStart(engines[1]));
    expect(mapTimeAcrossVersions(engines[0], engines[1], 0)).toBe(0);
  });

  it("补全不把 completed 写回 running", async () => {
    const { workflow, runtime } = setup();
    const runStore = new RecordingRunStore();
    runtime.runStore = runStore;
    const { final } = await runProgressive(runtime, workflow, {
      seed: { question: "关于再审，下列说法正确的是？", language: "zh" },
      runId: "r-status",
      deferred: new Set(["scenario"]),
    });
    const completed = runStore.statuses.indexOf("completed");
    expect(completed).toBeGreaterThanOrEqual(0);
    expect(runStore.statuses.slice(completed + 1)).not.toContain("running");
    expect(final?.manifest.status).toBe("completed");
  });

  it("装配里没有可延后阶段时只跑一趟", async () => {
    const { workflow, runtime } = setup();
    const { first, final } = await runProgressive(runtime, workflow, { seed: { question: "q", language: "zh" }, runId: "r2", deferred: new Set(["nothing"]) });
    expect(final).toBeUndefined();
    expect(first.manifest.stageRuns.some((run) => run.stageId === "scenario")).toBe(true);
  });

  it("重放未完成的增强时去掉这些阶段", () => {
    const meta = (status: "pending" | "done" | "failed") =>
      ({ runId: "r", source: "player", question: "q", createdAt: "", status: "completed", domain: "general", enhancement: { status, stages: ["scenario"] } }) as RunMeta;
    const has = (status: "pending" | "done" | "failed") => replayWorkflow(meta(status)).stages.some((stage) => stage.id === "scenario");
    expect([has("pending"), has("failed"), has("done")]).toEqual([false, false, true]);
  });

  it("必选依赖标成可延后时报错", async () => {
    const { workflow, runtime } = setup();
    await expect(
      runProgressive(runtime, workflow, { seed: { question: "q", language: "zh" }, runId: "r3", deferred: new Set(["content-model"]) })
    ).rejects.toThrow(/不存在的阶段/);
  });
});
