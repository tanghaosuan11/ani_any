import { describe, expect, it } from "vitest";
import type { BeatPlan, CapabilitySnapshot, ContentModel } from "@aniany/contracts";
import { generalDomainPack } from "@aniany/domains";
import { goldenCases } from "../../../tests/fixtures/golden";
import { direct } from "../src/direction-planner";

const descriptor = (id: string) => ({
  id,
  kind: "visual" as const,
  version: "1",
  summary: id,
  supports: [],
  refs: [],
  constraints: {},
  platforms: ["web"],
});

const capability: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-geometry",
  targetProfile: "web",
  visual: ["visual.text", "visual.geometry"].map(descriptor),
  interaction: [],
  contentHash: "c",
};

const shape = {
  viewBox: { width: 400, height: 300 },
  points: [
    { id: "A", x: 40, y: 40, label: "A" },
    { id: "B", x: 340, y: 40, label: "B" },
    { id: "C", x: 40, y: 240, label: "C" },
  ],
  segments: [{ from: "A", to: "B" }],
};

describe("几何事实", () => {
  it("挂在对应步骤的 beat 上", () => {
    const base = goldenCases[0]!.contentModel;
    const stepId = base.steps![0]!.id;
    const contentModel = { ...base, geometry: [{ ...shape, stepRef: stepId }] } as unknown as ContentModel;
    const plan = direct({ contentModel, capability, frame: base.frame });
    const beat = plan.scenes.flatMap((scene) => scene.beats).find((candidate) => candidate.contentStepRef === stepId);
    expect(beat?.visual.requiredCapabilities).toEqual(["visual.geometry"]);
  });

  it("能力未声明时不选几何", () => {
    const base = goldenCases[0]!.contentModel;
    const stepId = base.steps![0]!.id;
    const contentModel = { ...base, geometry: [{ ...shape, stepRef: stepId }] } as unknown as ContentModel;
    const plan = direct({ contentModel, capability: { ...capability, visual: [descriptor("visual.text")] }, frame: base.frame });
    const beat = plan.scenes.flatMap((scene) => scene.beats).find((candidate) => candidate.contentStepRef === stepId);
    expect(beat?.visual.requiredCapabilities).not.toContain("visual.geometry");
  });

  it("composition 原样交给 geometry 组件", () => {
    const base = goldenCases[0]!.contentModel;
    const stepId = base.steps![0]!.id;
    const contentModel = { ...base, geometry: [{ ...shape, stepRef: stepId }] } as unknown as ContentModel;
    const beat = { id: "b1", contentStepRef: stepId, narration: { text: "看图" } } as BeatPlan;
    const props = generalDomainPack.composition.composeProps!(beat, "geometry", undefined, { contentModel, sceneIndex: 0, beatIndex: 0 });
    expect(props).toEqual(shape);
  });
});
