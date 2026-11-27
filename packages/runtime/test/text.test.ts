import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

const playable = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "text",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 3000,
  interactions: [
    {
      id: "t1",
      kind: "text",
      schemaVersion: "text/1",
      feature: "interaction.text",
      payload: { label: "理由", multiline: true, minLength: 5, maxLength: 60, pauseAt: 1000 },
    },
  ],
});

describe("自由文字运行时", () => {
  it("tick 停在作答点", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.position).toBe(1000);
    expect(engine.paused).toBe(true);
    expect(engine.texts).toHaveLength(1);
  });

  it("提交后继续并保留文本", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerText("t1", "力改变运动状态")).toBe(true);
    expect(engine.paused).toBe(false);
    expect(engine.textState("t1")).toEqual({ value: "力改变运动状态", submitted: true });
  });

  it("低于 minLength / 超过 maxLength 不提交", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerText("t1", "短")).toBeUndefined();
    expect(engine.answerText("t1", "长".repeat(61))).toBeUndefined();
    expect(engine.paused).toBe(true);
  });

  it("跳过后不再暂停", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.skipText("t1")).toBe(true);
    engine.tick(5000);
    expect(engine.position).toBe(3000);
    expect(engine.textState("t1")).toEqual({ value: "", submitted: true });
  });
});
