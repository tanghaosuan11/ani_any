import { describe, expect, it } from "vitest";
import { PlayableDocumentV3Schema, type SceneDocument } from "@aniany/contracts";
import { paragraphRecipe } from "@aniany/components";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "../src/index";

const components = {
  schemaVersion: "component-snapshot/1" as const,
  id: "cs-match",
  targetProfile: "web" as const,
  components: [paragraphRecipe("text")],
  contentHash: "cs-match",
};

function documentWith(interaction?: { id: string; kind: "match" | "drag"; items: Array<{ id: string; label: string }>; targets: Array<{ id: string; label: string }>; correct: Record<string, string>; label?: string; pauseBeat: string }): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "match-doc",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-1", beatId: "b1", componentType: "text", props: { text: "配对" } }],
        beats: [
          { id: "b1", narration: { text: "配对" } },
          { id: "b2", narration: { text: "讲解" } },
        ],
        ...(interaction ? { interactions: [interaction] } : {}),
      },
    ],
  };
}

const match = {
  id: "m1",
  kind: "match" as const,
  items: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
  ],
  targets: [
    { id: "1", label: "1" },
    { id: "2", label: "2" },
  ],
  correct: { a: "1", b: "2" },
  label: "配对",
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

describe("match 编译", () => {
  it("产出 playable/3 与暂停时刻", () => {
    const artifact = compile(documentWith(match));
    expect(artifact.ok, artifact.issues.map((issue) => issue.message).join("\n")).toBe(true);
    const playable = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable));
    const envelope = playable.interactions![0]!;
    expect(envelope).toMatchObject({ kind: "match", feature: "interaction.match", schemaVersion: "match/1" });
    expect(envelope.payload).toMatchObject({ items: match.items, targets: match.targets, correct: match.correct, label: "配对" });
    expect((envelope.payload as { pauseAt: number }).pauseAt).toBeGreaterThan(0);
    expect(playable.requires).toContain("interaction.match");
  });

  it("drag 用同一映射产出 drag/1", () => {
    const artifact = compile(documentWith({ ...match, kind: "drag", id: "d1" }));
    expect(artifact.ok, artifact.issues.map((issue) => issue.message).join("\n")).toBe(true);
    const playable = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable));
    expect(playable.interactions![0]).toMatchObject({ kind: "drag", feature: "interaction.drag", schemaVersion: "drag/1" });
  });

  it("缺少条目答案时编译失败", () => {
    const artifact = compile(documentWith({ ...match, correct: { a: "1" } }));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_MATCH_ANSWERS")).toBe(true);
  });

  it("pauseBeat 不存在时编译失败", () => {
    const artifact = compile(documentWith({ ...match, pauseBeat: "missing" }));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_MATCH_BEAT")).toBe(true);
  });
});
