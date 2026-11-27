import { describe, expect, it } from "vitest";
import type { ContentModel, DirectionPlan, SceneRepresentation } from "@aniany/contracts";
import {
  diffBaselineRows,
  diffSnapshots,
  snapshotContentModel,
  snapshotDirectionPlan,
  snapshotSceneRepresentation,
} from "@aniany/debug-core";

const frame: ContentModel["frame"] = {
  intent: "explain",
  contentKind: "narrative",
  audience: { language: "zh" },
  depth: "standard",
  requiredCapabilities: [],
};

function content(patch: Partial<ContentModel> = {}): ContentModel {
  return {
    schemaVersion: "content-model/1",
    id: "cm",
    kind: "narrative",
    frame,
    sourceRefs: [],
    entities: [],
    claims: [{ id: "c1" }, { id: "c2" }],
    relations: [],
    steps: [
      { id: "s1", kind: "reason", description: "一", claimRefs: ["c1"] },
      { id: "s2", kind: "conclusion" },
    ],
    sections: [],
    assumptions: [],
    uncertainties: [],
    ...patch,
  };
}

function beat(id: string, stepRef: string, text: string, capabilities: string[] = ["visual.text"]): DirectionPlan["scenes"][number]["beats"][number] {
  return {
    id,
    contentStepRef: stepRef,
    semanticRefs: [],
    narration: { text, sentences: [text], claimRefs: [], semanticRefs: [] },
    visual: { requiredCapabilities: capabilities, preferredCapabilities: [], emphasisRefs: [] },
    interactionIntents: [],
  };
}

function direction(patch: Partial<DirectionPlan> = {}): DirectionPlan {
  return {
    schemaVersion: "direction-plan/1",
    id: "dp",
    contentModelRef: "cm",
    scenes: [
      { id: "scene-1", role: "develop", beats: [beat("beat-s1", "s1", "第一拍")] },
      { id: "scene-2", role: "summarize", beats: [beat("beat-s2", "s2", "总结")] },
    ],
    diagnostics: [],
    ...patch,
  };
}

function sceneRepresentation(): SceneRepresentation {
  return {
    schemaVersion: "scene-representation/2",
    id: "sr",
    directionPlanRef: "dp",
    contentModelRef: "cm",
    document: {
      schemaVersion: "2.0",
      id: "doc",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [
        {
          id: "scene-1",
          layout: { template: "steps" },
          nodes: [{ id: "n1", componentType: "stepList", props: {} }],
          beats: [{ id: "beat-s1", narration: { text: "第一拍" } }],
        },
      ],
    },
    nodeBindings: [{ nodeId: "n1", semanticRef: "s1", beatId: "beat-s1" }],
    beatBindings: [{ beatId: "beat-s1", teachingStepRef: "s1" }],
    interactionBindings: [],
    compositionReport: { capabilityGaps: [], selectionNotes: ["steps"] },
  };
}

describe("语义快照与 Diff", () => {
  it("内容快照保留 Step 引用与关系", () => {
    const snapshot = snapshotContentModel(content({ relations: [{ id: "r1", kind: "causes", fromRef: "c1", toRef: "c2" }] }));
    expect(snapshot.steps[0]?.claimRefs).toEqual(["c1"]);
    expect(snapshot.relations[0]).toMatchObject({ id: "r1", kind: "causes" });
  });

  it("按 id 对齐 Step，不按索引", () => {
    const before = snapshotContentModel(content());
    const after = snapshotContentModel(
      content({
        steps: [
          { id: "s0", kind: "given" },
          { id: "s1", kind: "reason", description: "一", claimRefs: ["c1", "c2"] },
          { id: "s2", kind: "conclusion" },
        ],
      })
    );
    const changes = diffSnapshots(before, after);
    expect(changes.some((change) => change.path.includes("steps[s0]") && change.kind === "added")).toBe(true);
    expect(changes.some((change) => change.path.includes("steps[s1].claimRefs"))).toBe(true);
    expect(changes.some((change) => change.path.includes("steps[s1]") && change.kind === "removed")).toBe(false);
  });

  it("方向快照对比能力与旁白", () => {
    const before = snapshotDirectionPlan(direction());
    const after = snapshotDirectionPlan(
      direction({
        scenes: [
          { id: "scene-1", role: "develop", beats: [beat("beat-s1", "s1", "第一拍（改）", ["visual.steps"])] },
          { id: "scene-2", role: "summarize", beats: [beat("beat-s2", "s2", "总结")] },
        ],
      })
    );
    const changes = diffSnapshots(before, after);
    expect(changes.some((change) => change.path.includes("beats[beat-s1].narration"))).toBe(true);
    expect(changes.some((change) => change.path.includes("beats[beat-s1].capabilities"))).toBe(true);
  });

  it("场景快照包含节点与绑定", () => {
    const snapshot = snapshotSceneRepresentation(sceneRepresentation());
    expect(snapshot.scenes[0]?.nodes[0]).toMatchObject({ id: "n1", componentType: "stepList" });
    expect(snapshot.bindings.beat[0]).toMatchObject({ beatId: "beat-s1", teachingStepRef: "s1" });
    expect(snapshot.selectionNotes).toEqual(["steps"]);
  });
});

describe("baseline Diff", () => {
  it("按 runId 对齐并标出新增/变化", () => {
    const before = [{ runId: "r1", contentSnapshot: snapshotContentModel(content()) }];
    const after = [
      { runId: "r1", contentSnapshot: snapshotContentModel(content({ steps: [{ id: "s1", kind: "reason", claimRefs: [] }] })) },
      { runId: "r2", directionSnapshot: snapshotDirectionPlan(direction()) },
    ];
    const diffs = diffBaselineRows(before, after);
    expect(diffs.map((item) => item.runId)).toEqual(["r1", "r2"]);
    expect(diffs[0]?.changes.some((change) => change.path.startsWith("content."))).toBe(true);
    expect(diffs[1]?.changes[0]).toMatchObject({ kind: "added", after: "r2" });
  });

  it("完全一致时返回空", () => {
    const row = { runId: "r1", contentSnapshot: snapshotContentModel(content()) };
    expect(diffBaselineRows([row], [row])).toEqual([]);
  });
});
