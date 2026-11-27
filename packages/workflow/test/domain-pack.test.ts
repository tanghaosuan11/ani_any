import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ComponentSnapshot, ContentModel, RunRequest } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { algebraDomainPack } from "@aniany/domains";
import { ScriptedChatModel } from "@aniany/models";
import { InMemoryArtifactStore, InMemoryCacheStore, InMemoryRunStore, runPipeline } from "@aniany/pipeline";
import { createAuthoringWorkflow } from "../src/index";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-1",
  targetProfile: "web",
  components: [textRecipe("text", { implements: ["visual.text"] })],
  contentHash: "cs-hash",
};

const capabilitySnapshot: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-1",
  targetProfile: "web",
  visual: [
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

const extraction = {
  concepts: [{ id: "c-x", term: "方程" }],
  claims: [
    { id: "claim-1", text: "x = 2", evidenceRefs: [], confidence: "high", verification: "verified", modality: "computed" },
  ],
  relations: [],
  uncertainties: [],
  frame: {
    intent: "solve",
    domainPackId: "algebra",
    contentKind: "computed",
    audience: { language: "zh" },
    depth: "standard",
    requiredCapabilities: ["visual.text"],
  },
};

describe("DomainPack 接入内容模型", () => {
  it("computed 题走求解器并给 payload", async () => {
    const chat = new ScriptedChatModel("fake-chat", () => extraction);
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      components,
      capabilitySnapshot,
      domainPack: algebraDomainPack,
      compileSettings: {
        themePreset: "classroom",
        measurerProfile: "naive-text/1",
        layoutEngine: { id: "stack", version: "1" },
        components,
        limits: {},
      },
    });

    const runtime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
    const seed: RunRequest = { question: "解方程 2x + 3 = 7", language: "zh" };
    const result = await runPipeline(runtime, workflow, { seed });

    const kpRef = result.outputs["knowledge"]!;
    const knowledge = (await runtime.store.read(kpRef)).payload as { modelProvenance?: { promptVersion: string } };
    expect(knowledge.modelProvenance?.promptVersion).toBeTruthy();
    expect(knowledge.modelProvenance?.promptVersion).not.toBe("1");

    const cmRef = result.outputs["content-model"]!;
    const contentModel = (await runtime.store.read(cmRef)).payload as ContentModel;

    expect(contentModel.kind).toBe("computed");
    expect(contentModel.domainPayload?.packId).toBe("algebra");
    expect((contentModel.domainPayload?.payload as { roots: number[] }).roots).toEqual([2]);

    const titles = contentModel.steps?.map((s) => s.title);
    expect(titles).toEqual(["观察", "移项", "化简", "求解"]);
  });
});
