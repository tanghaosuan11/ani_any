import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "@aniany/runtime";
import { interactionRows } from "@aniany/debug-core";

const playable = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "doc-interactions",
  theme: { id: "classroom" },
  scene: {
    root: {
      kind: "group",
      children: [
        { kind: "leaf", id: "beats", shape: { kind: "text", runs: [{ text: "步骤" }] }, paint: [] },
        { kind: "leaf", id: "detail", shape: { kind: "text", runs: [{ text: "展开内容" }] }, paint: [] },
      ],
    },
  },
  timeline: [{ kind: "show", sceneId: "s", beatId: "b", nodeId: "beats", at: 0, duration: 0 }],
  duration: 2000,
  interactions: [
    {
      id: "reveal-1",
      kind: "reveal",
      schemaVersion: "reveal/1",
      feature: "interaction.reveal",
      payload: { trigger: "beats", targets: ["detail"], freezeAt: 800 },
    },
    {
      id: "fill-1",
      kind: "fill",
      schemaVersion: "fill/1",
      feature: "interaction.fill",
      payload: { input: "number", answers: ["25"], pauseAt: 1200, unit: "m" },
    },
    { id: "text-1", kind: "text", schemaVersion: "text/1", feature: "interaction.text", payload: { pauseAt: 1500 } },
    {
      id: "slider-1",
      kind: "slider",
      schemaVersion: "slider/1",
      feature: "interaction.slider",
      payload: { parameter: "r", min: 0, max: 10, value: 3, targetNodeId: "detail", track: { x: 0, y: 0, width: 100, height: 10, space: "screen" } },
    },
  ],
});

const noInteraction = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "doc-empty",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 1000,
});

describe("交互面板行", () => {
  it("reveal 行默认未展开", () => {
    const row = interactionRows(new PlaybackEngine(playable)).find((item) => item.id === "reveal-1");
    expect(row).toMatchObject({ at: 800, trigger: "beats", state: "未展开" });
    expect(row?.tone).toBeUndefined();
  });

  it("展开 reveal 后标记已展开", () => {
    const engine = new PlaybackEngine(playable);
    engine.toggleInteraction("reveal-1");
    const row = interactionRows(engine).find((item) => item.id === "reveal-1");
    expect(row?.state).toBe("已展开");
    expect(row?.tone).toBe("ok");
  });

  it("填空答对标记正确", () => {
    const engine = new PlaybackEngine(playable);
    engine.answerFill("fill-1", "25");
    const row = interactionRows(engine).find((item) => item.id === "fill-1");
    expect(row).toMatchObject({ at: 1200, state: "25 · 正确", tone: "ok" });
  });

  it("填空答错标记错误", () => {
    const engine = new PlaybackEngine(playable);
    engine.answerFill("fill-1", "30");
    const row = interactionRows(engine).find((item) => item.id === "fill-1");
    expect(row?.state).toBe("30 · 错误");
    expect(row?.tone).toBe("err");
  });

  it("文字作答只标已提交", () => {
    const engine = new PlaybackEngine(playable);
    engine.answerText("text-1", "二十5");
    const row = interactionRows(engine).find((item) => item.id === "text-1");
    expect(row?.state).toBe("二十5 · 已提交");
    expect(row?.tone).toBeUndefined();
  });

  it("无交互返回空数组", () => {
    expect(interactionRows(new PlaybackEngine(noInteraction))).toEqual([]);
  });

  it("滑杆行显示当前参数值", () => {
    const row = interactionRows(new PlaybackEngine(playable)).find((item) => item.id === "slider-1");
    expect(row).toMatchObject({ state: "r = 3", trigger: "detail" });
  });
});
