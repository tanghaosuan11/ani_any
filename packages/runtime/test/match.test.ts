import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

const playable = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "match",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 3000,
  interactions: [
    {
      id: "m1",
      kind: "match",
      schemaVersion: "match/1",
      feature: "interaction.match",
      payload: {
        items: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
        targets: [
          { id: "1", label: "1" },
          { id: "2", label: "2" },
        ],
        correct: { a: "1", b: "2" },
        pauseAt: 1000,
      },
    },
  ],
});

describe("配对运行时", () => {
  it("全部配对后提交判对", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.paused).toBe(true);
    expect(engine.assignMatch("m1", "a", "1")).toBe(true);
    expect(engine.assignMatch("m1", "b", "2")).toBe(true);
    expect(engine.submitMatch("m1")).toBe(true);
    expect(engine.paused).toBe(false);
    expect(engine.matchState("m1")).toEqual({ assignments: { a: "1", b: "2" }, submitted: true, correct: true });
  });

  it("未全部配对不能提交", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    engine.assignMatch("m1", "a", "1");
    expect(engine.submitMatch("m1")).toBeUndefined();
    expect(engine.paused).toBe(true);
  });

  it("错误映射判错", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    engine.assignMatch("m1", "a", "2");
    engine.assignMatch("m1", "b", "1");
    expect(engine.submitMatch("m1")).toBe(false);
  });

  it("重新指定会覆盖旧目标", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    engine.assignMatch("m1", "a", "2");
    engine.assignMatch("m1", "a", "1");
    expect(engine.matchState("m1")?.assignments).toEqual({ a: "1" });
    expect(engine.clearMatch("m1", "a")).toBe(true);
    expect(engine.matchState("m1")?.assignments).toEqual({});
  });

  it("answerMatch 一次提交整张映射", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerMatch("m1", { a: "1", b: "2" })).toBe(true);
    expect(engine.state().assignments).toEqual({ m1: { a: "1", b: "2" } });
  });

  it("跳转保留配对", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    engine.assignMatch("m1", "a", "1");
    engine.seek(0);
    expect(engine.matchState("m1")?.assignments).toEqual({ a: "1" });
    expect(engine.paused).toBe(false);
  });
});
