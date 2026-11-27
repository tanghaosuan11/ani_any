import { describe, expect, it } from "vitest";
import type {
  ContentModel,
  DirectionPlan,
  KnowledgePack,
  SceneRepresentation,
} from "@aniany/contracts";
import { evaluateCoverage, verify } from "../src/index";

const knowledge: KnowledgePack = {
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
    {
      id: "claim-2",
      text: "x = 3",
      evidenceRefs: [],
      confidence: "low",
      verification: "unverified",
      modality: "computed",
    },
  ],
  relations: [],
  uncertainties: [],
  frame: {
    intent: "solve",
    contentKind: "computed",
    audience: { language: "zh" },
    depth: "standard",
    requiredCapabilities: [],
  },
  modelProvenance: { provider: "fake", model: "fake", promptVersion: "1" },
};

function makeContentModel(steps: ContentModel["steps"]): ContentModel {
  return {
    schemaVersion: "content-model/1",
    id: "cm-1",
    kind: "computed",
    frame: {
      intent: "solve",
      contentKind: "computed",
      audience: { language: "zh" },
      depth: "standard",
      requiredCapabilities: [],
    },
    sourceRefs: ["src-1"],
    entities: [{ id: "e-1", kind: "variable", label: "x" }],
    claims: [{ id: "claim-1" }],
    relations: [],
    steps,
    target: { id: "claim-1" },
    assumptions: [],
    uncertainties: [],
  };
}

function makeDirectionPlan(beats: DirectionPlan["scenes"][number]["beats"]): DirectionPlan {
  return {
    schemaVersion: "direction-plan/1",
    id: "dp-1",
    contentModelRef: "cm-1",
    scenes: [{ id: "scene-1", role: "develop", beats }],
    diagnostics: [],
  };
}

function makeRepresentation(beatBindings: SceneRepresentation["beatBindings"]): SceneRepresentation {
  return {
    schemaVersion: "scene-representation/2",
    id: "repr-1",
    directionPlanRef: "dp-1",
    contentModelRef: "cm-1",
    document: {
      schemaVersion: "2.0",
      id: "doc-1",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [{ id: "scene-1", layout: { template: "stack" }, nodes: [], beats: [] }],
    },
    nodeBindings: [{ nodeId: "n-1", semanticRef: "e-1", beatId: "b-1" }],
    beatBindings,
    interactionBindings: [],
    compositionReport: {},
  };
}

const beat = (id: string, stepRef: string): DirectionPlan["scenes"][number]["beats"][number] => ({
  id,
  contentStepRef: stepRef,
  semanticRefs: ["e-1"],
  visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
  narration: { text: "步骤", sentences: ["步骤"], claimRefs: ["claim-1"], semanticRefs: ["e-1"] },
  interactionIntents: [],
});

describe("coverage", () => {
  it("全部 step 覆盖 → pass", () => {
    const contentModel = makeContentModel([
      { id: "s-1", title: "移项" },
      { id: "s-2", title: "求解" },
    ]);
    const directionPlan = makeDirectionPlan([beat("b-1", "s-1"), beat("b-2", "s-2")]);
    const repr = makeRepresentation([
      { beatId: "b-1", teachingStepRef: "s-1" },
      { beatId: "b-2", teachingStepRef: "s-2" },
    ]);

    const report = evaluateCoverage(directionPlan, repr, contentModel);
    expect(report.status).toBe("pass");
    // contentStep → beat → node 追踪：s-1 通过 b-1 关联到 node n-1。
    const step1 = report.coverage.steps.find((s) => s.stepRef === "s-1")!;
    expect(step1.beats).toContain("b-1");
    expect(step1.nodes).toContain("n-1");
    expect(step1.semanticRefs).toContain("e-1");
  });

  it("存在未覆盖的 step → fail", () => {
    const contentModel = makeContentModel([
      { id: "s-1", title: "移项" },
      { id: "s-2", title: "求解" },
      { id: "s-3", title: "未讲解" },
    ]);
    const directionPlan = makeDirectionPlan([beat("b-1", "s-1"), beat("b-2", "s-2")]);
    const repr = makeRepresentation([
      { beatId: "b-1", teachingStepRef: "s-1" },
      { beatId: "b-2", teachingStepRef: "s-2" },
    ]);

    const report = evaluateCoverage(directionPlan, repr, contentModel);
    expect(report.status).toBe("fail");
  });
});

describe("coverage：合法引用与故意不讲", () => {
  const bound = (nodeId: string, beatId: string, semanticRef: string) => ({ ...makeRepresentation([{ beatId, nodeIds: [nodeId] }]), nodeBindings: [{ nodeId, semanticRef, beatId }] });

  it("节点绑到步骤不算无法解析", () => {
    const cm = makeContentModel([{ id: "s1", title: "第一步" }]);
    const report = evaluateCoverage(makeDirectionPlan([beat("b1", "s1")]), bound("n1", "b1", "s1"), cm);
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("绑到不存在的引用仍报 error，且诊断随报告返回", () => {
    const cm = makeContentModel([{ id: "s1", title: "第一步" }]);
    const report = evaluateCoverage(makeDirectionPlan([beat("b1", "s1")]), bound("n1", "b1", "ghost"), cm);
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.severity])).toEqual([["COVERAGE_UNRESOLVED_NODE", "error"]]);
  });

  it("声明的漏讲只给 info", () => {
    const cm = makeContentModel([{ id: "s1", title: "第一步" }, { id: "s2", title: "知识点", kind: "knowledge" }, { id: "s3", title: "漏了" }]);
    const plan = { ...makeDirectionPlan([beat("b1", "s1")]), omittedSteps: [{ stepRef: "s2", reason: "policy.introduceKnowledge" }] };
    const report = evaluateCoverage(plan, makeRepresentation([{ beatId: "b1", nodeIds: [] }]), cm);
    expect(report.diagnostics.map((d) => [d.code, d.severity, d.targetRef])).toEqual([
      ["COVERAGE_OMITTED_STEP", "info", "s2"],
      ["COVERAGE_MISSING_STEP", "error", "s3"],
    ]);
  });
});

describe("verification", () => {
  it("列出 unverified claim", () => {
    const contentModel = makeContentModel([{ id: "s-1", title: "x" }]);
    const directionPlan = makeDirectionPlan([beat("b-1", "s-1")]);
    const report = verify(knowledge, contentModel, directionPlan);
    expect(report.checks.unverified).toContain("claim-2");
    expect(report.checks.conflicting).toHaveLength(0);
  });
});

describe("verification：主张溯源与不确定性", () => {
  const narrated = (id: string, stepRef: string, claimRefs: string[]) => ({ ...beat(id, stepRef), narration: { ...beat(id, stepRef).narration, claimRefs } });

  it("未核实给 warning，坏引用给 error", () => {
    const report = verify(knowledge, makeContentModel([{ id: "s-1", title: "x" }]), makeDirectionPlan([narrated("b-1", "s-1", ["claim-2", "ghost"])]));
    expect(report.diagnostics.map((d) => [d.code, d.severity])).toEqual([
      ["VERIFICATION_UNKNOWN_CLAIM", "error"],
      ["VERIFICATION_UNCERTAIN_NARRATED", "warning"],
    ]);
    expect(report.checks.uncertainNarrated).toEqual([{ beatId: "b-1", claimId: "claim-2", verification: "unverified" }]);
  });

  it("无支撑主张的步骤只给 info", () => {
    const cm = makeContentModel([{ id: "s-1", title: "x" }, { id: "s-2", title: "y" }, { id: "s-g", kind: "given" }]);
    const report = verify(knowledge, cm, makeDirectionPlan([narrated("b-1", "s-1", ["claim-1"]), narrated("b-2", "s-2", []), narrated("b-3", "s-g", [])]));
    expect(report.checks.unbackedSteps).toEqual(["s-2"]);
    expect(report.diagnostics.map((d) => [d.code, d.severity])).toEqual([["VERIFICATION_UNBACKED_STEPS", "info"]]);
  });

  it("已加限定措辞的旁白不报警", () => {
    const b = narrated("b-1", "s-1", ["claim-2"]);
    const hedged = { ...b, narration: { ...b.narration, text: "一般认为，x" } };
    const report = verify(knowledge, makeContentModel([{ id: "s-1", title: "x" }]), makeDirectionPlan([hedged]));
    expect(report.diagnostics).toEqual([]);
  });

  it("结论置信低给 warning", () => {
    const cm = makeContentModel([{ id: "s-c", kind: "conclusion" }]);
    const low = { ...knowledge, conclusion: { answer: "x = 2", confidence: "low" as const } };
    const plan = makeDirectionPlan([narrated("b-1", "s-c", ["claim-1"])]);
    expect(verify(low, cm, plan).diagnostics.map((d) => [d.code, d.severity])).toEqual([["VERIFICATION_CONCLUSION_CONFIDENCE", "warning"]]);
    expect(verify({ ...low, conclusion: { ...low.conclusion, confidence: "medium" } }, cm, plan).diagnostics[0]!.severity).toBe("info");
    expect(verify(low, makeContentModel([{ id: "s-1", title: "x" }]), makeDirectionPlan([narrated("b-1", "s-1", ["claim-1"])])).diagnostics).toEqual([]);
  });
});

