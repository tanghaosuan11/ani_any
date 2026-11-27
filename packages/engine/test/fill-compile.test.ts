import { describe, expect, it } from "vitest";
import { PlayableDocumentV3Schema, type SceneDocument } from "@aniany/contracts";
import { paragraphRecipe } from "@aniany/components";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "../src/index";

const components = {
  schemaVersion: "component-snapshot/1" as const,
  id: "cs-fill",
  targetProfile: "web" as const,
  components: [paragraphRecipe("text")],
  contentHash: "cs-fill",
};

function documentWith(interaction?: SceneDocument["scenes"][number]["interactions"] extends (infer T)[] | undefined ? T : never): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "fill-doc",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-1", beatId: "b1", componentType: "text", props: { text: "x = ?" } }],
        beats: [
          { id: "b1", narration: { text: "求 x" } },
          { id: "b2", narration: { text: "讲解" } },
        ],
        ...(interaction ? { interactions: [interaction] } : {}),
      },
    ],
  };
}

const fill = {
  id: "fill-1",
  kind: "fill" as const,
  input: "number" as const,
  answers: ["2"],
  tolerance: 0.01,
  label: "x =",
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

describe("fill 编译", () => {
  it("产出 playable/3 与暂停时刻", () => {
    const artifact = compile(documentWith(fill));
    expect(artifact.ok, artifact.issues.map((issue) => issue.message).join("\n")).toBe(true);
    const playable = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable));
    const envelope = playable.interactions![0]!;
    expect(envelope).toMatchObject({ kind: "fill", feature: "interaction.fill", schemaVersion: "fill/1" });
    expect(envelope.payload).toMatchObject({ input: "number", answers: ["2"], tolerance: 0.01, label: "x =" });
    expect((envelope.payload as { pauseAt: number }).pauseAt).toBeGreaterThan(0);
    expect(playable.requires).toContain("interaction.fill");
  });

  it("多空填空透传 blanks", () => {
    const multi = {
      id: "fill-1",
      kind: "fill" as const,
      blanks: [
        { id: "x", label: "x =", input: "number" as const, answers: ["3"] },
        { id: "y", label: "y =", input: "number" as const, answers: ["2"] },
      ],
      label: "最终答案",
      scoring: "partial" as const,
      pauseBeat: "b1",
    };
    const artifact = compile(documentWith(multi));
    expect(artifact.ok, artifact.issues.map((issue) => issue.message).join("\n")).toBe(true);
    const envelope = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable)).interactions![0]!;
    expect(envelope.payload).toMatchObject({ blanks: multi.blanks, label: "最终答案", scoring: "partial" });
  });

  it("透传单位与符号键盘", () => {
    const artifact = compile(documentWith({ ...fill, unit: "N", keypad: true }));
    const envelope = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable)).interactions![0]!;
    expect(envelope.payload).toMatchObject({ unit: "N", keypad: true });
  });

  it("pauseBeat 不存在时编译失败", () => {
    const artifact = compile(documentWith({ ...fill, pauseBeat: "missing" }));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_FILL_BEAT")).toBe(true);
  });
});
