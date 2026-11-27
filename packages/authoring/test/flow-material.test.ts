import { describe, expect, it } from "vitest";
import type { FlowPlanBundle, LessonScript } from "@aniany/contracts";
import { FlowMaterialSchema } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { attachFlowBeatRefs, defineFlowMaterialStage, flowMaterialFromPlan } from "../src/flow-material";

const plan: FlowPlanBundle = {
  schemaVersion: "flow-plan/1",
  id: "fp-1",
  chart: {
    nodes: [
      { id: "g", kind: "given", text: "已知", stepRef: "s1" },
      { id: "t", kind: "step", text: "计算", stepRef: "s2" },
      { id: "w", kind: "wrong", text: "易错", detail: "错因", stepRef: "s2" },
      { id: "r", kind: "result", text: "结论", stepRef: "s3" },
    ],
    edges: [
      { id: "e1", from: "g", to: "t" },
      { id: "e2", from: "t", to: "w" },
      { id: "e3", from: "t", to: "r" },
    ],
  },
};

const lessonScript: LessonScript = {
  schemaVersion: "lesson-script/1",
  id: "ls-1",
  contentModelRef: "cm-1",
  beats: [
    {
      id: "b1",
      stepRef: "s1",
      narration: { text: "已知", sentences: ["已知"], claimRefs: [], semanticRefs: [] },
      teaching: { emphasisRefs: [] },
      interactionIntents: [],
    },
    {
      id: "b2",
      stepRef: "s2",
      narration: { text: "计算", sentences: ["计算"], claimRefs: [], semanticRefs: [] },
      teaching: { emphasisRefs: [] },
      interactionIntents: [],
    },
    {
      id: "b3",
      stepRef: "s2",
      narration: { text: "再计算", sentences: ["再计算"], claimRefs: [], semanticRefs: [] },
      teaching: { emphasisRefs: [] },
      interactionIntents: [],
    },
  ],
  diagnostics: [],
};

describe("FlowMaterial 转换", () => {
  it("主线排除 wrong，节点顺序不再承载语义", () => {
    const material = flowMaterialFromPlan(plan, "solve");
    expect(FlowMaterialSchema.safeParse(material).success).toBe(true);
    expect(material.chart?.mode).toBe("solve");
    expect(material.chart?.mainPath).toEqual(["g", "t", "r"]);
    expect(material.chart?.nodes.map((node) => node.id)).toEqual(["g", "t", "w", "r"]);
  });

  it("mainPath 跟随 Lesson Script 顺序，不跟随数组", () => {
    const shuffled: FlowPlanBundle = {
      schemaVersion: "flow-plan/1",
      id: "fp-shuffled",
      chart: {
        nodes: [
          { id: "r", kind: "result", text: "结论", stepRef: "s3" },
          { id: "w", kind: "wrong", text: "易错", detail: "错因", stepRef: "s2" },
          { id: "t", kind: "step", text: "计算", stepRef: "s2" },
          { id: "g", kind: "given", text: "已知", stepRef: "s1" },
        ],
        edges: [
          { id: "e1", from: "g", to: "t" },
          { id: "e2", from: "t", to: "r" },
        ],
      },
    };
    const material = flowMaterialFromPlan(shuffled, "solve", lessonScript);
    expect(material.chart?.nodes.map((node) => node.id)).toEqual(["r", "w", "t", "g"]);
    expect(material.chart?.mainPath).toEqual(["g", "t", "r"]);
  });

  it("没有图时不产出 chart", () => {
    const material = flowMaterialFromPlan({ schemaVersion: "flow-plan/1", id: "fp-2" }, "procedure");
    expect(material.chart).toBeUndefined();
    expect(FlowMaterialSchema.safeParse(material).success).toBe(true);
  });

  it("mainPath 引用不存在节点时拒绝", () => {
    const invalid = {
      schemaVersion: "flow-plan/2",
      id: "fp-3",
      chart: {
        mode: "solve",
        nodes: [
          { id: "a", kind: "given", text: "A", stepRef: "s1" },
          { id: "b", kind: "result", text: "B", stepRef: "s2" },
        ],
        edges: [{ id: "e", from: "a", to: "b" }],
        mainPath: ["a", "missing"],
      },
    };
    expect(FlowMaterialSchema.safeParse(invalid).success).toBe(false);
  });

  it("只在 Step 恰好一个 Beat 时补 beatRef", () => {
    const material = attachFlowBeatRefs(flowMaterialFromPlan(plan, "solve"), lessonScript);
    expect(material.chart?.nodes.find((node) => node.id === "g")?.beatRef).toBe("b1");
    expect(material.chart?.nodes.find((node) => node.id === "t")?.beatRef).toBeUndefined();
    expect(material.chart?.nodes.find((node) => node.id === "r")?.beatRef).toBeUndefined();
  });

  it("适配 Stage 输出合法 FlowMaterial", async () => {
    const stage = defineFlowMaterialStage();
    const outcome = await stage.execute(undefined as never, {
      flowPlan: plan,
      lessonScript,
      contentModel: goldenCases[0]!.contentModel,
    });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;
    expect(FlowMaterialSchema.safeParse(outcome.output).success).toBe(true);
    expect(stage.artifactKind).toBe("flow-material");
    expect(stage.artifactSchemaVersion).toBe("flow-plan/2");
  });
});
