import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ComponentSnapshot, CompiledArtifact, RunRequest } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { ScriptedChatModel, ScriptedVisionModel } from "@aniany/models";
import {
  InMemoryArtifactStore,
  InMemoryCacheStore,
  InMemoryRunStore,
  runPipeline,
} from "@aniany/pipeline";
import { createAuthoringWorkflow, createBuildWorkflow, withAnswerStage } from "../src/index";

function makeComponents(): ComponentSnapshot {
  return {
    schemaVersion: "component-snapshot/1",
    id: "cs-1",
    targetProfile: "web",
    components: [
      textRecipe("text", { implements: ["visual.text"] }),
      textRecipe("equation", { implements: ["visual.equation.transform"] }),
    ],
    contentHash: "cs-hash",
  };
}

function makeCapabilitySnapshot(): CapabilitySnapshot {
  return {
    schemaVersion: "capability-snapshot/1",
    id: "cap-1",
    targetProfile: "web",
    visual: [
      {
        id: "visual.equation.transform",
        kind: "visual",
        version: "1",
        summary: "变换方程",
        supports: [],
        refs: [],
        constraints: {},
        platforms: ["web"],
      },
      {
        id: "visual.text",
        kind: "visual",
        version: "1",
        summary: "文本",
        supports: [],
        refs: [],
        constraints: {},
        platforms: ["web"],
      },
    ],
    interaction: [],
    contentHash: "cap-hash",
  };
}

const extraction = {
  concepts: [{ id: "c-x", term: "方程" }],
  claims: [
    {
      id: "claim-1",
      text: "x = 2",
      evidenceRefs: [],
      confidence: "high",
      verification: "verified",
      modality: "computed",
    },
  ],
  relations: [],
  uncertainties: [],
  frame: {
    intent: "solve",
    contentKind: "computed",
    audience: { language: "zh", level: "middle" },
    depth: "standard",
    requiredCapabilities: ["visual.equation.transform"],
  },
};

describe("垂直切片端到端", () => {
  it("六个阶段全链路装配", async () => {
    const chat = new ScriptedChatModel("fake-chat", () => extraction);
    const vision = new ScriptedVisionModel("fake-vision", () => ({ description: "方程题" }));

    const components = makeComponents();
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      vision,
      components,
      capabilitySnapshot: makeCapabilitySnapshot(),
      compileSettings: {
        themePreset: "classroom",
        measurerProfile: "naive-text/1",
        layoutEngine: { id: "stack", version: "1" },
        components,
        limits: {},
      },
    });

    const runtime = {
      store: new InMemoryArtifactStore(),
      runStore: new InMemoryRunStore(),
      cacheStore: new InMemoryCacheStore(),
    };

    const seed: RunRequest = { question: "解方程 2x + 3 = 7", language: "zh" };
    const result = await runPipeline(runtime, workflow, { seed });

    expect(result.manifest.status).toBe("completed");

    const compileRef = result.outputs["compile"];
    expect(compileRef).toBeDefined();
    const compiled = (await runtime.store.read(compileRef!)).payload as CompiledArtifact;
    expect(compiled.schemaVersion).toBe("compiled-artifact/3");
    expect(compiled.ok).toBe(true);

    const playable = JSON.parse(compiled.playable);
    expect(playable.timeline.length).toBeGreaterThan(0);
    expect(playable.scene.root.children.length).toBe(1);

    // 横向报告阶段：产出报告，但不被任何阶段依赖。
    const coverage = (await runtime.store.read(result.outputs["coverage"]!)).payload as { status: string; diagnostics: unknown[] };
    expect(coverage.status).toBe("pass");
    expect(result.outputs["verification"]).toBeDefined();
    expect(workflow.stages.some((stage) => stage.dependencies.some((d) => d.stageId === "coverage" || d.stageId === "verification"))).toBe(false);
  });

  it("文档输入走 lesson 仍可编译", async () => {
    const chat = new ScriptedChatModel("fake-chat", () => extraction);
    const components = makeComponents();
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      components,
      capabilitySnapshot: makeCapabilitySnapshot(),
      compileSettings: { themePreset: "classroom", measurerProfile: "naive-text/1", layoutEngine: { id: "stack", version: "1" }, components, limits: {} },
    });

    const runtime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
    const seed: RunRequest = {
      document: { id: "doc-e2e", title: "解方程", text: "解方程 2x + 3 = 7。\n\n两边减 3，得到 2x = 4。", format: "text" },
      mode: "lesson",
      language: "zh",
    };
    const result = await runPipeline(runtime, workflow, { seed });

    expect(result.manifest.status).toBe("completed");
    const compiled = (await runtime.store.read(result.outputs["compile"]!)).payload as CompiledArtifact;
    expect(compiled.ok).toBe(true);
    const source = (await runtime.store.read(result.outputs["source"]!)).payload as { spans?: Array<{ origin?: { kind?: string } }> };
    expect(source.spans?.every((span) => span.origin?.kind === "document")).toBe(true);
  });

  it("mixed 同时产出回答与编译", async () => {
    const chat = new ScriptedChatModel("fake-chat", () => extraction);
    const components = makeComponents();
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      components,
      capabilitySnapshot: makeCapabilitySnapshot(),
      compileSettings: { themePreset: "classroom", measurerProfile: "naive-text/1", layoutEngine: { id: "stack", version: "1" }, components, limits: {} },
    });

    const runtime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
    const result = await runPipeline(runtime, withAnswerStage(workflow), {
      seed: { question: "解方程 2x + 3 = 7", language: "zh", mode: "answer", presentation: "mixed" } satisfies RunRequest,
    });

    expect(result.manifest.status).toBe("completed");
    expect(result.outputs["answer"]).toBeDefined();
    expect(result.outputs["compile"]).toBeDefined();
  });

  it("只装 6 个基线阶段也能编译", async () => {
    const chat = new ScriptedChatModel("fake-chat", () => extraction);
    const components = makeComponents();
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      components,
      capabilitySnapshot: makeCapabilitySnapshot(),
      compileSettings: { themePreset: "classroom", measurerProfile: "naive-text/1", layoutEngine: { id: "stack", version: "1" }, components, limits: {} },
    });
    // 可选阶段 + 只报告的横向阶段都去掉，只剩基线 6 个。
    const optional = new Set(["derivation", "figure-plan", "scenario", "flow-plan", "coverage", "verification"]);
    const baseline = { ...workflow, stages: workflow.stages.filter((stage) => !optional.has(stage.id)) };
    expect(baseline.stages.map((stage) => stage.id)).toEqual(["source", "knowledge", "content-model", "direction", "composition", "compile"]);

    const runtime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
    const result = await runPipeline(runtime, baseline, { seed: { question: "解方程 2x + 3 = 7", language: "zh" } satisfies RunRequest });
    expect(result.manifest.status).toBe("completed");
    const compiled = (await runtime.store.read(result.outputs["compile"]!)).payload as CompiledArtifact;
    expect(compiled.ok).toBe(true);
  });

  it("同 seed 重跑产物哈希一致", async () => {
    const chat = new ScriptedChatModel("fake-chat", () => extraction);
    const components = makeComponents();
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      components,
      capabilitySnapshot: makeCapabilitySnapshot(),
      compileSettings: {
        themePreset: "classroom",
        measurerProfile: "naive-text/1",
        layoutEngine: { id: "stack", version: "1" },
        components,
        limits: {},
      },
    });

    const seed: RunRequest = { question: "解方程 2x + 3 = 7", language: "zh" };

    const r1 = await runPipeline(
      { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() },
      workflow,
      { seed }
    );
    const r2 = await runPipeline(
      { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() },
      workflow,
      { seed }
    );

    const a1 = r1.manifest.outputs["compile"];
    const a2 = r2.manifest.outputs["compile"];
    expect(a1!.contentHash).toBe(a2!.contentHash);
  });

  it("Build 用固定事实重编译", async () => {
    const chat = new ScriptedChatModel("fake-chat", () => extraction);
    const components = makeComponents();
    const compileSettings = {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
    };
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      components,
      capabilitySnapshot: makeCapabilitySnapshot(),
      compileSettings,
    });
    const store = new InMemoryArtifactStore();
    const source = await runPipeline(
      { store, runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() },
      workflow,
      { seed: { question: "解方程 2x + 3 = 7", language: "zh" } satisfies RunRequest }
    );

    const build = await runPipeline(
      { store, runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() },
      createBuildWorkflow({ composition: { components }, compile: compileSettings }),
      {
        seed: null,
        runId: "build-1",
        seedOutputs: {
          "content-model": source.outputs["content-model"]!,
          direction: source.outputs["direction"]!,
        },
      }
    );

    expect(build.manifest.status).toBe("completed");
    const original = (await store.read(source.outputs["compile"]!)).payload;
    const rebuilt = (await store.read(build.outputs["compile"]!)).payload;
    expect(rebuilt).toEqual(original);
  });
});

describe("情景浮层端到端（scenario → composition → compile）", () => {
  it("情景面板编译成按句出现的浮层", async () => {
    const panel = {
      stepRef: "step-claim-1",
      columns: [{ id: "c1", title: "方程", entities: ["eq"] }],
      entities: [{ id: "eq", kind: "document", label: "2x + 3 = 7" }],
      marks: [{ id: "ok", entity: "eq", kind: "tick" }],
      reveal: [["eq"], ["ok"]],
    };
    const chat = new ScriptedChatModel("fake-chat", (request) => (request.system?.includes("情景设计者") ? { panels: [panel] } : extraction));
    const components: ComponentSnapshot = {
      ...makeComponents(),
      components: [...makeComponents().components, { ...textRecipe("scenario"), implements: ["visual.scenario"] }],
    };
    const run = async (withScenario: boolean) => {
      const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
        chat,
        ...(withScenario ? { scenarioModel: chat } : {}),
        components,
        capabilitySnapshot: makeCapabilitySnapshot(),
        compileSettings: { themePreset: "classroom", measurerProfile: "naive-text/1", layoutEngine: { id: "stack", version: "1" }, components, limits: {} },
      });
      const runtime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
      const result = await runPipeline(runtime, workflow, { seed: { question: "解方程 2x + 3 = 7", language: "zh" } });
      expect(result.manifest.status).toBe("completed");
      const compiled = (await runtime.store.read(result.outputs["compile"]!)).payload as CompiledArtifact;
      expect(compiled.ok).toBe(true);
      return JSON.parse(compiled.playable) as { timeline: Array<{ kind: string; nodeId?: string; at?: number }> };
    };

    const playable = await run(true);
    const shows = playable.timeline.filter((e) => e.kind === "show" && e.nodeId?.includes("scenario-"));
    expect(shows.map((e) => e.nodeId!.split(":").at(-1))).toEqual(expect.arrayContaining([expect.stringMatching(/^scenario-beat-step-claim-1$/), expect.stringMatching(/#e-eq$/), expect.stringMatching(/#m-ok$/)]));
    expect(playable.timeline.some((e) => e.kind === "hide" && e.nodeId?.endsWith("scenario-beat-step-claim-1"))).toBe(true);

    const plain = await run(false);
    expect(plain.timeline.some((e) => e.nodeId?.includes("scenario-"))).toBe(false);
  });
});

describe("explanationUnits 全链路", () => {
  const narrativeExtraction = {
    concepts: [{ id: "c1", term: "瑞利散射" }],
    claims: [
      { id: "c1", text: "短波散射更强", evidenceRefs: [], confidence: "high" as const, verification: "verified" as const, modality: "text" as const },
      { id: "c2", text: "天空呈蓝色", evidenceRefs: [], confidence: "high" as const, verification: "verified" as const, modality: "text" as const },
    ],
    relations: [],
    uncertainties: [],
    frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
    conclusion: { answer: "瑞利散射", explanation: ["短波散射更强", "天空呈蓝色"], explanationClaimRefs: [["c1"], ["c2"]] },
  };
  const units = {
    schemaVersion: "explanation-units/1",
    units: [
      { id: "u1", text: "空气分子散射短波", claimRefs: ["c1"], relationRefs: [] },
      { id: "u2", text: "天空因此呈蓝色", claimRefs: ["c2"], relationRefs: [] },
    ],
  };

  it("Knowledge units 投影到 ContentModel 并编译", async () => {
    const chat = new ScriptedChatModel("fake-chat", (request) =>
      request.system?.includes("讲解组织器") ? units : narrativeExtraction
    );
    const components = makeComponents();
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      components,
      capabilitySnapshot: makeCapabilitySnapshot(),
      compileSettings: {
        themePreset: "classroom",
        measurerProfile: "naive-text/1",
        layoutEngine: { id: "stack", version: "1" },
        components,
        limits: {},
      },
      explanationUnits: true,
    });
    const runtime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
    const result = await runPipeline(runtime, workflow, { seed: { question: "为什么天空是蓝色的？", language: "zh" } });
    expect(result.manifest.status).toBe("completed");
    const knowledge = (await runtime.store.read(result.outputs["knowledge"]!)).payload as { explanationUnits?: unknown[] };
    expect(knowledge.explanationUnits).toHaveLength(2);
    const contentModel = (await runtime.store.read(result.outputs["content-model"]!)).payload as { steps?: Array<{ kind: string; description?: string }> };
    expect(contentModel.steps?.filter((step) => step.kind === "reason").map((step) => step.description)).toEqual([
      "空气分子散射短波",
      "天空因此呈蓝色",
    ]);
    const compiled = (await runtime.store.read(result.outputs["compile"]!)).payload as CompiledArtifact;
    expect(compiled.ok).toBe(true);
  });
});
