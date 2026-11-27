import { describe, expect, it } from "vitest";
import { paragraphRecipe } from "@aniany/components";
import { FONT_METRICS_PROFILE, TEXT_ROLES } from "@aniany/core";
import type { KernelNode, PlayableDocument, SceneDocument } from "@aniany/contracts";
import { compileDocument } from "../src/index";
import { resolveTextRole } from "../src/text-roles";

const node = (props: Record<string, unknown>) => ({ id: "t", componentType: "text", props });

describe("文字角色：composition 选角色，compile 按设计令牌展开", () => {
  it("显式属性优先，未知角色保留", () => {
    expect(resolveTextRole(node({ text: "标题", textRole: "scene-heading" })).props).toEqual({ ...TEXT_ROLES["scene-heading"], text: "标题", textRole: "scene-heading" });
    expect(resolveTextRole(node({ text: "标题", textRole: "scene-heading", colorToken: "text.primary" })).props.colorToken).toBe("text.primary");
    const unknown = node({ text: "x", textRole: "nope" });
    expect(resolveTextRole(unknown)).toBe(unknown);
    const plain = node({ text: "x" });
    expect(resolveTextRole(plain)).toBe(plain);
  });

  it("编译结果与直接写样式一致", () => {
    const doc = (props: Record<string, unknown>): SceneDocument => ({
      schemaVersion: "2.0",
      id: "d",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [{ id: "s1", layout: { template: "center" }, nodes: [{ id: "t", beatId: "b1", componentType: "text", props }], beats: [{ id: "b1", narration: { text: "旁白" } }] }],
    });
    const compile = (props: Record<string, unknown>) =>
      JSON.parse(
        compileDocument(doc(props), {
          themePreset: "classroom",
          measurerProfile: FONT_METRICS_PROFILE,
          layoutEngine: { id: "stack", version: "1" },
          components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [paragraphRecipe("text")], contentHash: "cs" },
          limits: {},
          viewport: { width: 1920, height: 1080 },
        }).playable
      ) as PlayableDocument;
    const byRole = compile({ text: "01 · 移项", textRole: "scene-heading" });
    const byProps = compile({ text: "01 · 移项", ...TEXT_ROLES["scene-heading"] });
    expect(byRole).toEqual(byProps);
    const leaf = JSON.stringify(byRole.scene.root as KernelNode);
    expect(leaf).toContain('"token":"text.subtitle"');
    expect(leaf).toContain('"token":"accent.primary"');
  });
});
