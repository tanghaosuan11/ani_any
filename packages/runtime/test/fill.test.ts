import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

const playable = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "fill",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 3000,
  interactions: [
    {
      id: "f1",
      kind: "fill",
      schemaVersion: "fill/1",
      feature: "interaction.fill",
      payload: { input: "number", answers: ["2"], tolerance: 0.1, pauseAt: 1000, label: "x =" },
    },
  ],
});

describe("填空运行时", () => {
  it("tick 停在作答点", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.position).toBe(1000);
    expect(engine.paused).toBe(true);
  });

  it("数字答案按容差判对", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerFill("f1", "2.05")).toBe(true);
    expect(engine.paused).toBe(false);
    expect(engine.fillState("f1")).toEqual({ value: "2.05", submitted: true, correct: true });
  });

  it("答错保留输入值", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerFill("f1", "3")).toBe(false);
    expect(engine.fillState("f1")).toMatchObject({ value: "3", submitted: true, correct: false });
  });

  it("空答案不能提交", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerFill("f1", "  ")).toBeUndefined();
    expect(engine.paused).toBe(true);
  });

  it("跳过不给对错", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.skipFill("f1")).toBe(true);
    expect(engine.fillState("f1")).toEqual({ value: "", submitted: true });
  });

  it("跳转保留已答", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    engine.answerFill("f1", "2");
    engine.seek(0);
    expect(engine.fillState("f1")?.value).toBe("2");
    expect(engine.paused).toBe(false);
  });
});

const multi = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "fill-multi",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 3000,
  interactions: [
    {
      id: "f1",
      kind: "fill",
      schemaVersion: "fill/1",
      feature: "interaction.fill",
      payload: {
        blanks: [
          { id: "x", label: "x =", input: "number", answers: ["3"] },
          { id: "y", label: "y =", input: "number", answers: ["2"] },
        ],
        pauseAt: 1000,
        label: "最终答案",
      },
    },
  ],
});

describe("多空填空运行时", () => {
  it("全对才判对", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    expect(engine.answerFillBlanks("f1", { x: "3", y: "2" })).toBe(true);
    expect(engine.fillBlanksState("f1")).toMatchObject({
      submitted: true,
      correct: true,
      correctCount: 2,
      total: 2,
      blanks: [
        { id: "x", value: "3", correct: true },
        { id: "y", value: "2", correct: true },
      ],
    });
  });

  it("错一个保留逐空结果", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    expect(engine.answerFillBlanks("f1", { x: "3", y: "4" })).toBe(false);
    expect(engine.fillBlanksState("f1")).toMatchObject({ correct: false, correctCount: 1, total: 2 });
    expect(engine.fillBlanksState("f1")?.blanks.map((blank) => blank.correct)).toEqual([true, false]);
  });

  it("缺空不能提交", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    expect(engine.answerFillBlanks("f1", { x: "3" })).toBeUndefined();
    expect(engine.paused).toBe(true);
  });

  it("跳过不给逐空对错", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    expect(engine.skipFill("f1")).toBe(true);
    expect(engine.fillBlanksState("f1")).toMatchObject({ submitted: true, blanks: [{ id: "x", value: "" }, { id: "y", value: "" }] });
  });

  it("单空入口不接受多空", () => {
    const engine = new PlaybackEngine(multi);
    engine.tick(2000);
    expect(engine.fillState("f1")).toBeUndefined();
    expect(engine.answerFill("f1", "3")).toBeUndefined();
  });
});
