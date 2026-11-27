import { describe, expect, it } from "vitest";
import { PlayableDocumentV3Schema, validateInteractionEnvelope, type KernelNode, type SceneDocument } from "@aniany/contracts";
import { boardRecipe, paragraphRecipe } from "@aniany/components";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "../src/index";
import { overlayVisibleAt, revealEnvelope } from "../src/interaction-compile";

const components = {
  schemaVersion: "component-snapshot/1" as const,
  id: "cs-choice",
  targetProfile: "web" as const,
  components: [boardRecipe(), paragraphRecipe("text")],
  contentHash: "cs-choice",
};

function documentWith(interactions: SceneDocument["scenes"][number]["interactions"]): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "choice-doc",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "board" },
        nodes: [
          {
            id: "board-1",
            beatId: "b1",
            componentType: "board",
            props: {
              blocks: [
                { id: "stem", text: "题干" },
                { id: "a", text: "A. 甲" },
                { id: "b", text: "B. 乙" },
              ],
            },
          },
        ],
        beats: [
          { id: "b1", narration: { text: "题目" } },
          { id: "b2", narration: { text: "讲解" } },
        ],
        ...(interactions ? { interactions } : {}),
      },
    ],
  };
}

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

const choice = {
  id: "choice-1",
  kind: "choice" as const,
  options: [
    { id: "a", nodeId: "board-1", part: "a" },
    { id: "b", nodeId: "board-1", part: "b" },
  ],
  correct: ["b"],
};

function nodeIds(root: KernelNode): Set<string> {
  const ids = new Set<string>();
  const walk = (node: KernelNode): void => {
    if (node.kind === "transform") return walk(node.child);
    if (node.id) ids.add(node.id);
    if (node.kind === "group") node.children.forEach(walk);
  };
  walk(root);
  return ids;
}

describe("choice 编译", () => {
  it("产出 playable/3 信封", () => {
    const artifact = compile(documentWith([choice]));
    expect(artifact.ok, artifact.issues.map((issue) => issue.message).join("\n")).toBe(true);
    const playable = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable));
    expect(playable.interactions).toHaveLength(1);
    const envelope = playable.interactions![0]!;
    expect(envelope.kind).toBe("choice");
    expect(validateInteractionEnvelope(envelope).ok).toBe(true);
    const payload = envelope.payload as {
      correct: string[];
      multiple: boolean;
      pauseAt: number;
      options: Array<{ id: string; correct: boolean; hitArea: { space: string; width: number } }>;
    };
    expect(payload.correct).toEqual(["b"]);
    expect(payload.multiple).toBe(false);
    expect(payload.options.map((option) => option.id)).toEqual(["a", "b"]);
    expect(payload.options.map((option) => option.correct)).toEqual([false, true]);
    expect(payload.options.every((option) => option.hitArea.space === "world" && option.hitArea.width > 0)).toBe(true);
    expect(payload.pauseAt).toBeGreaterThan(0);
    expect(playable.requires).toContain("interaction.choice");
  });

  it("为选项生成三份状态层", () => {
    const artifact = compile(documentWith([choice]));
    const playable = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable));
    const payload = playable.interactions![0]!.payload as { options: Array<{ states: Record<string, string> }> };
    const ids = payload.options.flatMap((option) => Object.values(option.states));
    expect(ids).toHaveLength(6);
    const nodes = nodeIds(playable.scene.root);
    expect(ids.every((id) => nodes.has(id))).toBe(true);
  });

  it("没有 choice 仍是 playable/2", () => {
    const artifact = compile(documentWith(undefined));
    expect(artifact.ok).toBe(true);
    expect(JSON.parse(artifact.playable).schemaVersion).toBe("playable/2");
  });

  it("部件不存在时编译失败", () => {
    const artifact = compile(documentWith([{ ...choice, options: [{ id: "a", nodeId: "board-1", part: "missing" }, choice.options[1]!] }]));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_CHOICE_PART")).toBe(true);
  });

  it("correct 悬空时编译失败", () => {
    const artifact = compile(documentWith([{ ...choice, correct: ["z"] }]));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_CHOICE_CORRECT")).toBe(true);
  });
});

describe("浮层可见性", () => {
  const entries = [
    { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "s1:ov", at: 100 },
    { kind: "hide", sceneId: "s1", beatId: "b1", nodeId: "s1:ov", at: 300 },
  ] as never;
  it("按 show/hide 判断暂停时刻", () => {
    expect(overlayVisibleAt(entries, "s1:ov", 99)).toBe(false);
    expect(overlayVisibleAt(entries, "s1:ov", 200)).toBe(true);
    expect(overlayVisibleAt(entries, "s1:ov", 300)).toBe(true);
    expect(overlayVisibleAt(entries, "s1:ov", 301)).toBe(false);
    expect(overlayVisibleAt(entries, "s1:other", 200)).toBe(false);
  });
});

describe("reveal 转信封", () => {
  it("保留 id 与 payload", () => {
    const envelope = revealEnvelope({ id: "r1", kind: "reveal", trigger: "e", targets: ["c"], freezeAt: 100 });
    expect(envelope).toEqual({
      id: "r1",
      kind: "reveal",
      schemaVersion: "reveal/1",
      feature: "interaction.reveal",
      payload: { trigger: "e", targets: ["c"], freezeAt: 100 },
    });
  });
});
