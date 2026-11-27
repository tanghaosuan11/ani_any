import { describe, expect, it } from "vitest";
import type { ContentModel, ScenePlan } from "@aniany/contracts";
import { defaultLayoutPolicy, resolveSceneLayout } from "../src/layout-policy";

function cm(kind: ContentModel["kind"], intent: ContentModel["frame"]["intent"] = "solve"): ContentModel {
  return { kind, frame: { intent } } as unknown as ContentModel;
}

function scene(role: ScenePlan["role"] = "develop", hasFormula = false): ScenePlan {
  return { id: "s", role, beats: hasFormula ? [{ formula: "x", visual: {} }] : [] } as unknown as ScenePlan;
}

describe("resolveSceneLayout（布局策略，声明式）", () => {
  it("公式场景用 derivation", () => {
    expect(resolveSceneLayout(scene("develop", true), cm("computed"), defaultLayoutPolicy).template).toBe("derivation");
  });

  it("procedural 用 flow 与视口宽", () => {
    expect(resolveSceneLayout(scene("develop", false), cm("procedural", "how-to"), defaultLayoutPolicy)).toEqual({
      template: "flow",
      widthBudget: "viewport",
      arrange: "column",
    });
  });

  it("comparative → grid", () => {
    expect(resolveSceneLayout(scene("compare", false), cm("comparative", "compare"), defaultLayoutPolicy).template).toBe("grid");
  });

  it("其它 → 默认 center", () => {
    expect(resolveSceneLayout(scene("introduce", false), cm("computed"), defaultLayoutPolicy).template).toBe("center");
  });

  it("材料焦点幕用 board", () => {
    const withMaterial = { id: "s", role: "develop", beats: [{ visual: { focus: "material" } }, { visual: {} }] } as unknown as ScenePlan;
    expect(resolveSceneLayout(withMaterial, cm("narrative"), defaultLayoutPolicy).template).toBe("board");
  });

  it("自定义 policy 覆盖：default 生效", () => {
    const policy = { id: "p", version: "1", default: { template: "grid" as const } };
    expect(resolveSceneLayout(scene(), cm("computed"), policy).template).toBe("grid");
  });
});
