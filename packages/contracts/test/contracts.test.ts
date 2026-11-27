import { describe, expect, it } from "vitest";
import {
  CapabilitySnapshotSchema,
  ClaimSchema,
  CompiledArtifactSchema,
  ContentModelSchema,
  DirectionPlanSchema,
  InteractionPlanSchema,
  KnowledgePackSchema,
  PatternIdSchema,
  SceneDocumentSchema,
  SceneRepresentationSchema,
  SourceBundleSchema,
  StepSchema,
  SourceReadingSchema,
  SCHEMA_VERSIONS,
  STAGE_IDS,
  assertSemanticId,
  type SourceBundle,
  type KnowledgePack,
  type ContentModel,
  type DirectionPlan,
  type SceneDocument,
  type SceneRepresentation,
  type CompiledArtifact,
} from "../src/index";

/** 深拷贝后允许随意篡改字段，用于反例（绕开严格类型）。 */
function mutate(base: unknown, patch: (draft: any) => void): any {
  const draft: any = structuredClone(base);
  patch(draft);
  return draft;
}

/* ---- 合法的完整样本（正例）---- */

const validSourceBundle: SourceBundle = {
  id: "src-1",
  request: { question: "解方程 2x + 3 = 7", language: "zh" },
  assets: [
    {
      id: "asset-1",
      contentHash: "hash",
      mime: "image/png",
      width: 100,
      height: 100,
      byteSize: 1000,
      storageKey: "s3://foo",
      normalizationProfile: "default",
    },
  ],
  readings: [
    {
      schemaVersion: "source-reading/1",
      id: "reading-1",
      assetRef: "asset-1",
      textBlocks: [{ text: "2x + 3 = 7", confidence: "high" }],
      figures: [{ description: "一道方程题" }],
      uncertainties: [],
      modelProvenance: {
        provider: "openai",
        model: "vision-v1",
        promptVersion: "1",
        imageHash: "hash",
      },
    },
  ],
  diagnostics: [],
};

const validKnowledgePack: KnowledgePack = {
  id: "kp-1",
  concepts: [{ id: "c-1", term: "方程" }],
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
  relations: [{ id: "r-1", kind: "part-of", fromRef: "c-1", toRef: "claim-1" }],
  uncertainties: [],
  frame: {
    intent: "solve",
    contentKind: "computed",
    audience: { language: "zh", level: "middle" },
    depth: "standard",
    requiredCapabilities: ["visual.equation.transform"],
  },
  modelProvenance: { provider: "fake", model: "fake", promptVersion: "1" },
};

const validContentModel: ContentModel = {
  schemaVersion: "content-model/1",
  id: "cm-1",
  kind: "computed",
  frame: {
    intent: "solve",
    contentKind: "computed",
    audience: { language: "zh", level: "middle" },
    depth: "standard",
    requiredCapabilities: ["visual.equation.transform"],
  },
  sourceRefs: ["src-1"],
  entities: [{ id: "e-1", kind: "variable", label: "x" }],
  claims: [{ id: "claim-1" }],
  relations: [{ id: "r-1" }],
  steps: [{ id: "s-1", title: "移项" }],
  target: { id: "t-1", description: "x 的值" },
  assumptions: [],
  uncertainties: [],
  domainPayload: { packId: "algebra", packVersion: "1", payload: { roots: [2] } },
};

const validDirectionPlan: DirectionPlan = {
  schemaVersion: "direction-plan/1",
  id: "dp-1",
  contentModelRef: "cm-1",
  scenes: [
    {
      id: "scene-1",
      role: "develop",
      beats: [
        {
          id: "beat-1",
          contentStepRef: "s-1",
          semanticRefs: ["e-1"],
          visual: {
            requiredCapabilities: ["visual.equation.transform"],
            preferredCapabilities: [],
            emphasisRefs: ["e-1"],
          },
          narration: { text: "两边同时减去 3", sentences: ["两边同时减去 3"], claimRefs: [], semanticRefs: ["e-1"] },
          interactionIntents: [],
        },
      ],
    },
  ],
  diagnostics: [],
};

const validSceneDocument: SceneDocument = {
  schemaVersion: "2.0",
  id: "doc-1",
  language: "zh",
  theme: { id: "classroom" },
  assets: [],
  scenes: [
    {
      id: "scene-1",
      layout: { template: "equation" },
      nodes: [{ id: "n-1", componentType: "equation", props: { latex: "2x+3=7" } }],
      beats: [{ id: "b-1", narration: { text: "看这个方程" }, timeline: ["show", "n-1"] }],
    },
  ],
};

const validSceneRepresentation: SceneRepresentation = {
  schemaVersion: "scene-representation/2",
  id: "repr-1",
  directionPlanRef: "dp-1",
  contentModelRef: "cm-1",
  document: validSceneDocument,
  nodeBindings: [{ nodeId: "n-1", semanticRef: "e-1" }],
  beatBindings: [{ beatId: "b-1", stateRef: "e-1" }],
  interactionBindings: [],
  compositionReport: {},
};

const validCompiledArtifact: CompiledArtifact = {
  schemaVersion: "compiled-artifact/3",
  artifactId: "a-1",
  documentRevision: "doc-1",
  buildFingerprint: "fp",
  artifactHash: "ah",
  playable: "encoded-data",
  ok: true,
  issues: [],
};

/* ---- 测试 ---- */

describe("source 合同", () => {
  it("正例：SourceBundle 校验通过", () => {
    expect(SourceBundleSchema.safeParse(validSourceBundle).success).toBe(true);
  });

  it("反例：SourceAsset mime 非法", () => {
    const bad = mutate(validSourceBundle, (d) => {
      d.assets[0].mime = "image/gif";
    });
    expect(SourceBundleSchema.safeParse(bad).success).toBe(false);
  });

  it("SourceReading 版本必须是字面量", () => {
    const bad = mutate(validSourceBundle, (d) => {
      d.readings[0].schemaVersion = "1.0";
    });
    expect(SourceReadingSchema.safeParse(validSourceBundle.readings[0]).success).toBe(true);
    expect(SourceBundleSchema.safeParse(bad).success).toBe(false);
  });
});

describe("knowledge 合同", () => {
  it("正例：KnowledgePack 校验通过", () => {
    expect(KnowledgePackSchema.safeParse(validKnowledgePack).success).toBe(true);
  });

  it("旧产物无 explanationUnits 仍通过", () => {
    expect(KnowledgePackSchema.safeParse(validKnowledgePack).success).toBe(true);
    expect(KnowledgePackSchema.parse(validKnowledgePack).explanationUnits).toBeUndefined();
  });

  it("explanationUnits 缺省引用补空数组", () => {
    const parsed = KnowledgePackSchema.parse({ ...validKnowledgePack, explanationUnits: [{ id: "u1", text: "解释" }] });
    expect(parsed.explanationUnits?.[0]).toMatchObject({ claimRefs: [], relationRefs: [] });
  });

  it("非法 Claim verification 被拒", () => {
    const bad = mutate(validKnowledgePack, (d) => {
      d.claims[0].verification = "maybe";
    });
    expect(ClaimSchema.safeParse(bad.claims[0]).success).toBe(false);
  });
});

describe("content-model 合同", () => {
  it("正例：ContentModel 校验通过", () => {
    expect(ContentModelSchema.safeParse(validContentModel).success).toBe(true);
  });

  it("Step 核心字段冻结", () => {
    expect(Object.keys(StepSchema.shape).sort()).toEqual(
      ["claimRefs", "description", "formula", "id", "kind", "refs", "relationRefs", "section", "subject", "title", "transform", "verdict"].sort()
    );
  });

  it("反例：kind 非法", () => {
    const bad = mutate(validContentModel, (d) => {
      d.kind = "magic";
    });
    expect(ContentModelSchema.safeParse(bad).success).toBe(false);
  });
});

describe("direction 合同", () => {
  it("正例：DirectionPlan 校验通过", () => {
    expect(DirectionPlanSchema.safeParse(validDirectionPlan).success).toBe(true);
  });

  it("反例：scene role 非法", () => {
    const bad = mutate(validDirectionPlan, (d) => {
      d.scenes[0].role = "whatever";
    });
    expect(DirectionPlanSchema.safeParse(bad).success).toBe(false);
  });

  it("InteractionPlan 校验通过", () => {
    const plan = {
      id: "ip-1",
      intentRef: "ii-1",
      pattern: "single-choice",
      capabilityRef: "interaction.choice",
      bindings: { target: "e-1" },
      variables: [{ id: "v-1", min: 0, max: 3 }],
      effects: ["select", "reveal"],
    };
    expect(InteractionPlanSchema.safeParse(plan).success).toBe(true);
  });

  it("InteractionPlan 非法", () => {
    expect(PatternIdSchema.safeParse("voice-command").success).toBe(false);
  });
});

describe("composition 合同（新视觉文档模型）", () => {
  it("正例：SceneDocument 校验通过", () => {
    expect(SceneDocumentSchema.safeParse(validSceneDocument).success).toBe(true);
  });

  it("SceneRepresentation 通过", () => {
    expect(SceneRepresentationSchema.safeParse(validSceneRepresentation).success).toBe(true);
  });

  it("SceneDocument 版本必须是 2.0", () => {
    const bad = mutate(validSceneDocument, (d) => {
      d.schemaVersion = "1.0";
    });
    expect(SceneDocumentSchema.safeParse(bad).success).toBe(false);
  });
});

describe("compile 合同", () => {
  it("正例：CompiledArtifact 校验通过", () => {
    expect(CompiledArtifactSchema.safeParse(validCompiledArtifact).success).toBe(true);
  });

  it("错版本被拒绝", () => {
    const bad = mutate(validCompiledArtifact, (d) => {
      d.schemaVersion = "compiled-artifact/2";
    });
    expect(CompiledArtifactSchema.safeParse(bad).success).toBe(false);
  });
});

describe("能力与版本常量", () => {
  it("快照版本必须是字面量", () => {
    const snap = {
      schemaVersion: "capability-snapshot/1",
      id: "cs-1",
      targetProfile: "web",
      visual: [
        {
          id: "visual.equation.transform",
          kind: "visual",
          version: "1",
          summary: "变换方程",
          supports: ["show", "move"],
          refs: ["semantic.state"],
          constraints: {},
          platforms: ["web"],
        },
      ],
      interaction: [],
      contentHash: "h",
    };
    expect(CapabilitySnapshotSchema.safeParse(snap).success).toBe(true);
  });

  it("版本常量与错误码前缀存在", () => {
    expect(SCHEMA_VERSIONS.compiledArtifact).toBe("compiled-artifact/3");
    expect(STAGE_IDS.compile).toBe("compile");
  });

  it("语义 ID 校验", () => {
    expect(() => assertSemanticId("")).toThrow();
    expect(() => assertSemanticId("x")).not.toThrow();
  });
});

describe("事实部件命名（factPartOf）", () => {
  it("部件名由事实类别与 id 推出", async () => {
    const { factPartOf, SCENARIO_PART_PREFIX } = await import("../src/index");
    expect(factPartOf("entity", "c1")).toBe("e-c1");
    expect(factPartOf("relation", "r9")).toBe("r-r9");
    expect(factPartOf("entity", "x").startsWith(SCENARIO_PART_PREFIX.entity)).toBe(true);
    expect(factPartOf("relation", "x").startsWith(SCENARIO_PART_PREFIX.relation)).toBe(true);
  });
});
