import { describe, expect, it } from "vitest";
import { PlaybackEngine, hitTest } from "../src/index";

const playable = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "choice",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 5000,
  viewport: { width: 800, height: 600 },
  interactions: [
    {
      id: "c1",
      kind: "choice",
      schemaVersion: "choice/1",
      feature: "interaction.choice",
      payload: {
        options: [
          { id: "a", correct: false, hitArea: { x: 100, y: 100, width: 100, height: 40, space: "world" } },
          { id: "b", correct: true, hitArea: { x: 100, y: 160, width: 100, height: 40, space: "world" } },
        ],
        correct: ["b"],
        multiple: false,
        pauseAt: 1000,
      },
    },
  ],
});

describe("选择题运行时", () => {
  it("tick 停在作答点", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.position).toBe(1000);
    expect(engine.paused).toBe(true);
    expect(engine.state().paused).toBe(true);
  });

  it("作答后继续播放", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerChoice("c1", ["b"])).toBe(true);
    expect(engine.paused).toBe(false);
    expect(engine.choiceState("c1")).toEqual({ selected: ["b"], submitted: true, correct: true });
    engine.tick(1000);
    expect(engine.position).toBe(2000);
  });

  it("答错不阻塞继续", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerChoice("c1", ["a"])).toBe(false);
    expect(engine.choiceState("c1")).toMatchObject({ correct: false, submitted: true });
  });

  it("跳过后继续且不再暂停", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.skipChoice("c1")).toBe(true);
    engine.tick(5000);
    expect(engine.position).toBe(5000);
    expect(engine.choiceState("c1")?.submitted).toBe(true);
  });

  it("跳转不触发暂停、保留已答", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    engine.answerChoice("c1", ["b"]);
    engine.seek(0);
    expect(engine.paused).toBe(false);
    expect(engine.choiceState("c1")?.selected).toEqual(["b"]);
    engine.seek(3000);
    expect(engine.paused).toBe(false);
  });

  it("重复提交被拒绝", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    engine.answerChoice("c1", ["b"]);
    expect(engine.answerChoice("c1", ["a"])).toBe(false);
  });

  it("到作答点后命中选项", () => {
    const engine = new PlaybackEngine(playable);
    expect(hitTest(engine, { x: 120, y: 180 })).toBeUndefined();
    engine.tick(2000);
    expect(hitTest(engine, { x: 120, y: 180 })).toEqual({ interactionId: "c1", role: "option", optionId: "b" });
    expect(hitTest(engine, { x: 120, y: 120 })).toEqual({ interactionId: "c1", role: "option", optionId: "a" });
    engine.answerChoice("c1", ["b"]);
    expect(hitTest(engine, { x: 120, y: 180 })).toBeUndefined();
  });
});

describe("v3 reveal 信封", () => {
  const doc = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "reveal",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 1000,
    interactions: [
      { id: "r1", kind: "reveal", schemaVersion: "reveal/1", feature: "interaction.reveal", payload: { trigger: "e", targets: ["c"], freezeAt: 100 } },
    ],
  });

  it("归一化成 reveal 并可切换", () => {
    const engine = new PlaybackEngine(doc);
    expect(engine.reveals).toEqual([{ id: "r1", kind: "reveal", trigger: "e", targets: ["c"], freezeAt: 100 }]);
    expect(engine.toggleInteraction("r1")).toBe(true);
    expect(engine.state().revealed).toEqual(["r1"]);
  });
});

describe("选择题多选", () => {
  const multi = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "multi",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 3000,
    viewport: { width: 800, height: 600 },
    interactions: [
      {
        id: "m1",
        kind: "choice",
        schemaVersion: "choice/1",
        feature: "interaction.choice",
        payload: {
          options: [
            { id: "a", correct: true, hitArea: { x: 0, y: 0, width: 10, height: 10, space: "world" } },
            { id: "b", correct: true, hitArea: { x: 0, y: 20, width: 10, height: 10, space: "world" } },
            { id: "c", correct: false, hitArea: { x: 0, y: 40, width: 10, height: 10, space: "world" } },
          ],
          correct: ["a", "b"],
          multiple: true,
          pauseAt: 1000,
        },
      },
    ],
  });

  it("切换多选并提交", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    expect(engine.toggleChoice("m1", "a")).toEqual(["a"]);
    expect(engine.toggleChoice("m1", "b")).toEqual(["a", "b"]);
    expect(engine.toggleChoice("m1", "a")).toEqual(["b"]);
    expect(engine.toggleChoice("m1", "a")).toEqual(["b", "a"]);
    expect(engine.submitChoice("m1")).toBe(true);
    expect(engine.paused).toBe(false);
    expect(engine.choiceState("m1")).toMatchObject({ selected: ["b", "a"], submitted: true, correct: true });
  });

  it("空选择不能提交", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    expect(engine.submitChoice("m1")).toBeUndefined();
    expect(engine.paused).toBe(true);
  });

  it("提交后不再切换", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    engine.toggleChoice("m1", "a");
    engine.submitChoice("m1");
    expect(engine.toggleChoice("m1", "c")).toBeUndefined();
  });

  it("跳过也解除暂停", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    expect(engine.skipChoice("m1")).toBe(true);
    expect(engine.paused).toBe(false);
    engine.tick(3000);
    expect(engine.position).toBe(3000);
  });
});

describe("选择题状态层", () => {
  const layered = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "choice-layers",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        children: ["a-selected", "a-correct", "a-wrong", "b-selected", "b-correct", "b-wrong"].map((id) => ({
          kind: "leaf",
          id,
          shape: { kind: "rect", size: { width: 100, height: 40 } },
          paint: [{ kind: "fill", token: "interaction.state.idleFill" }],
        })),
      },
    },
    timeline: [],
    duration: 3000,
    viewport: { width: 800, height: 600 },
    interactions: [
      {
        id: "c1",
        kind: "choice",
        schemaVersion: "choice/1",
        feature: "interaction.choice",
        payload: {
          options: [
            {
              id: "a",
              correct: false,
              hitArea: { x: 100, y: 100, width: 100, height: 40, space: "world" },
              states: { selected: "a-selected", correct: "a-correct", wrong: "a-wrong" },
            },
            {
              id: "b",
              correct: true,
              hitArea: { x: 100, y: 160, width: 100, height: 40, space: "world" },
              states: { selected: "b-selected", correct: "b-correct", wrong: "b-wrong" },
            },
          ],
          correct: ["b"],
          multiple: false,
          pauseAt: 1000,
        },
      },
    ],
  });

  it("未作答时全部隐藏", () => {
    const engine = new PlaybackEngine(layered);
    const layers = engine.state().stateLayers;
    expect(layers.size).toBe(6);
    expect([...layers.values()].every((opacity) => opacity === 0)).toBe(true);
  });

  it("选中时只亮 selected", () => {
    const engine = new PlaybackEngine(layered);
    engine.tick(2000);
    engine.toggleChoice("c1", "b");
    const state = engine.state();
    expect(state.stateLayers.get("b-selected")).toBe(1);
    expect(state.opacities.get("b-selected")).toBe(1);
    expect(state.stateLayers.get("a-selected")).toBe(0);
  });

  it("答对后只亮 correct", () => {
    const engine = new PlaybackEngine(layered);
    engine.tick(2000);
    engine.answerChoice("c1", ["b"]);
    const layers = engine.state().stateLayers;
    expect(layers.get("b-correct")).toBe(1);
    expect(layers.get("b-selected")).toBe(0);
    expect(layers.get("a-wrong")).toBe(0);
  });

  it("答错后错项与正确项分层", () => {
    const engine = new PlaybackEngine(layered);
    engine.tick(2000);
    engine.answerChoice("c1", ["a"]);
    const layers = engine.state().stateLayers;
    expect(layers.get("a-wrong")).toBe(1);
    expect(layers.get("b-correct")).toBe(1);
    expect(layers.get("a-correct")).toBe(0);
  });

  it("跳过后不显示反馈", () => {
    const engine = new PlaybackEngine(layered);
    engine.tick(2000);
    engine.skipChoice("c1");
    expect([...engine.state().stateLayers.values()].every((opacity) => opacity === 0)).toBe(true);
  });
});
