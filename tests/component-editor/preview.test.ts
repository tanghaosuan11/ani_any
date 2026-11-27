import { describe, expect, it } from "vitest";
import type { SceneDocument } from "@aniany/contracts";
import { componentRecipe, editorCatalog, editorProfiles } from "../../scripts/lib/editor-catalog";
import { DEFAULT_PROFILE_ID } from "../../scripts/lib/editor-profile";
import { previewComponent, previewDocument } from "../../scripts/lib/component-preview";

describe("组件预览", () => {
  it("默认组件都能编译", () => {
    for (const entry of editorCatalog()) {
      const result = previewComponent(DEFAULT_PROFILE_ID, entry.type, entry.editor.defaults);
      expect(result.ok, `${entry.type}: ${result.error ?? ""}`).toBe(true);
      expect(result.playable, entry.type).toBeTypeOf("string");
    }
  });

  it("所有 profile 的默认值都能编译", () => {
    for (const profile of editorProfiles()) {
      for (const entry of profile.components) {
        const result = previewComponent(profile.id, entry.type, entry.editor.defaults);
        expect(result.ok, `${profile.id}/${entry.type}: ${result.error ?? ""}`).toBe(true);
      }
    }
  });

  it("受力图在 mechanics profile 能编译", () => {
    const entry = componentRecipe("mechanics", "diagram");
    expect(entry?.editor).toBeDefined();
    expect(previewComponent("mechanics", "diagram", entry!.editor!.defaults).ok).toBe(true);
  });

  it("presets 都能编译", () => {
    for (const entry of editorCatalog()) {
      for (const preset of entry.editor.presets ?? []) {
        const result = previewComponent(DEFAULT_PROFILE_ID, entry.type, preset.props);
        expect(result.ok, `${entry.type} ${preset.id}: ${result.error ?? ""}`).toBe(true);
      }
    }
  });

  it("未知组件返回错误", () => {
    expect(previewComponent(DEFAULT_PROFILE_ID, "missing", {})).toMatchObject({ ok: false });
  });

  it("未知 profile 返回错误", () => {
    expect(previewComponent("missing", "text", { text: "a" })).toMatchObject({ ok: false });
  });

  it("同名 diagram 按 profile 解析", () => {
    const spec = componentRecipe("general", "diagram")!.editor!.defaults;
    expect(previewComponent("general", "diagram", spec).ok).toBe(true);
    expect(previewComponent("circuit", "diagram", spec).ok).toBe(false);
  });

  it("非法 props 返回错误", () => {
    const result = previewComponent(DEFAULT_PROFILE_ID, "steps", { items: [42] });
    expect(result.ok).toBe(false);
  });
});

const twoNodeDocument: SceneDocument = {
  schemaVersion: "2.0",
  id: "preview-doc",
  language: "zh",
  theme: { id: "classroom" },
  assets: [],
  scenes: [
    {
      id: "s1",
      layout: { template: "center" },
      nodes: [
        { id: "n1", componentType: "text", props: { text: "文档预览" } },
        { id: "n2", componentType: "steps", props: { title: "步骤", items: ["甲", "乙"] } },
      ],
      beats: [{ id: "b1", narration: { text: "两节点" } }],
    },
  ],
};

describe("文档预览", () => {
  it("多节点文档能编译", () => {
    const result = previewDocument(DEFAULT_PROFILE_ID, twoNodeDocument);
    expect(result.ok, result.error ?? result.issues?.map((issue) => issue.message).join("\n")).toBe(true);
    expect(result.playable).toBeTypeOf("string");
  });

  it("文档缺字段返回错误", () => {
    const result = previewDocument(DEFAULT_PROFILE_ID, { schemaVersion: "2.0" });
    expect(result.ok).toBe(false);
    expect(result.error).toBeTypeOf("string");
  });

  it("文档预览按 profile 选组件", () => {
    expect(previewDocument("general", twoNodeDocument).ok).toBe(true);
    expect(previewDocument("circuit", twoNodeDocument).ok).toBe(false);
  });

  it("未知组件编译失败", () => {
    const document = structuredClone(twoNodeDocument);
    document.scenes[0]!.nodes[0] = { id: "n1", componentType: "missing", props: {} };
    const result = previewDocument(DEFAULT_PROFILE_ID, document);
    expect(result.ok).toBe(false);
    expect(result.issues?.some((issue) => issue.code === "COMPILE_VALIDATION")).toBe(true);
  });
});
