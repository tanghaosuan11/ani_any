import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, SceneDocument } from "@aniany/contracts";
import { annotationRecipe, paragraphRecipe } from "@aniany/components";
import { designRuleDiagnostics } from "../src/design-audit";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-design",
  targetProfile: "web",
  components: [annotationRecipe(), paragraphRecipe("text")],
  contentHash: "cs-design",
};

function document(props: Record<string, unknown>, componentType = "annotation"): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "design",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "board" },
        nodes: [{ id: "mark-1", beatId: "b1", componentType, props }],
        beats: [{ id: "b1", narration: { text: "讲解" } }],
      },
    ],
  };
}

const codes = (props: Record<string, unknown>, componentType?: string) =>
  designRuleDiagnostics(document(props, componentType), components).map((issue) => issue.code);

describe("强调手法白名单", () => {
  it("关键条件用白名单画法不报", () => {
    expect(codes({ meaning: "key", shape: "underline" })).toEqual([]);
  });

  it("关键条件用波浪线报出", () => {
    expect(codes({ meaning: "key", shape: "wave" })).toEqual(["DESIGN_R10"]);
  });

  it("判分勾叉不受强调规则限制", () => {
    expect(codes({ meaning: "correct", shape: "tick" })).toEqual([]);
  });

  it("非标注组件不参与", () => {
    expect(codes({ meaning: "key", shape: "wave" }, "text")).toEqual([]);
  });
});
