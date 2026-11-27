import { describe, expect, it } from "vitest";
import { PlayableDocumentV3Schema, type SceneDocument } from "@aniany/contracts";
import { paragraphRecipe } from "@aniany/components";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "../src/index";

const components = {
  schemaVersion: "component-snapshot/1" as const,
  id: "cs-text",
  targetProfile: "web" as const,
  components: [paragraphRecipe("text")],
  contentHash: "cs-text",
};

function documentWith(interaction: SceneDocument["scenes"][number]["interactions"] extends (infer T)[] | undefined ? T : never): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "text-doc",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-1", beatId: "b1", componentType: "text", props: { text: "写理由" } }],
        beats: [{ id: "b1", narration: { text: "写理由" } }, { id: "b2", narration: { text: "继续" } }],
        interactions: [interaction],
      },
    ],
  };
}

const text = {
  id: "text-1",
  kind: "text" as const,
  label: "你的理由",
  placeholder: "写下来",
  multiline: true,
  minLength: 5,
  pauseBeat: "b1",
};

function compile(document: SceneDocument) {
  return compileDocument(document, {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components,
    limits: {},
    viewport: { width: 800, height: 600 },
  });
}

describe("自由文字编译", () => {
  it("产出 playable/3 与暂停时刻", () => {
    const artifact = compile(documentWith(text));
    expect(artifact.ok, artifact.issues.map((issue) => issue.message).join("\n")).toBe(true);
    const playable = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable));
    const envelope = playable.interactions![0]!;
    expect(envelope).toMatchObject({ kind: "text", feature: "interaction.text", schemaVersion: "text/1" });
    expect(envelope.payload).toMatchObject({ label: "你的理由", multiline: true, minLength: 5 });
    expect((envelope.payload as { pauseAt: number }).pauseAt).toBeGreaterThan(0);
    expect(playable.requires).toContain("interaction.text");
  });

  it("pauseBeat 不存在时编译失败", () => {
    const artifact = compile(documentWith({ ...text, pauseBeat: "missing" }));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_TEXT_BEAT")).toBe(true);
  });
});
