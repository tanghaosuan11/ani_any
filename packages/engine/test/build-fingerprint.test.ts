import { describe, expect, it } from "vitest";
import type { CompileSettings, SceneDocument } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { compileDocument } from "../src/index";

function documentWithText(text = "x"): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "doc",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n1", componentType: "text", props: { text } }],
        beats: [{ id: "b1", narration: { text: "一" }, timeline: [] }],
      },
    ],
  };
}

function settings(overrides: Partial<CompileSettings> = {}): CompileSettings {
  return {
    themePreset: "classroom",
    measurerProfile: "naive-text/1",
    layoutEngine: { id: "stack", version: "1" },
    components: {
      schemaVersion: "component-snapshot/1",
      id: "cs",
      targetProfile: "web",
      components: [textRecipe("text", { implements: ["visual.text"] })],
      contentHash: "h1",
    },
    limits: {},
    viewport: { width: 1920, height: 1080 },
    ...overrides,
  };
}

const fingerprint = (overrides: Partial<CompileSettings> = {}, doc = documentWithText()) =>
  compileDocument(doc, settings(overrides)).buildFingerprint;

describe("构建指纹", () => {
  it("相同输入指纹稳定", () => {
    expect(fingerprint()).toBe(fingerprint());
  });

  it("文档内容变化会改变指纹", () => {
    expect(fingerprint({}, documentWithText("a"))).not.toBe(fingerprint({}, documentWithText("b")));
  });

  it("组件快照变化会改变指纹", () => {
    const changed = settings();
    changed.components = { ...changed.components, contentHash: "h2" };
    expect(compileDocument(documentWithText(), changed).buildFingerprint).not.toBe(fingerprint());
  });

  it("布局引擎变化会改变指纹", () => {
    expect(fingerprint({ layoutEngine: { id: "grid", version: "2" } })).not.toBe(fingerprint());
  });
});
