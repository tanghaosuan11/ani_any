import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

const playable = JSON.stringify({
  schemaVersion: "playable/3",
  documentId: "drag",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 3000,
  interactions: [
    {
      id: "d1",
      kind: "drag",
      schemaVersion: "drag/1",
      feature: "interaction.drag",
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

describe("拖拽运行时", () => {
  it("拖完提交判对", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.paused).toBe(true);
    expect(engine.assignDrag("d1", "a", "1")).toBe(true);
    expect(engine.assignDrag("d1", "b", "2")).toBe(true);
    expect(engine.submitDrag("d1")).toBe(true);
    expect(engine.dragState("d1")).toEqual({ assignments: { a: "1", b: "2" }, submitted: true, correct: true });
  });

  it("assignmentInteractions 合并 match/drag", () => {
    const engine = new PlaybackEngine(playable);
    expect(engine.assignmentInteractions.map((envelope) => envelope.kind)).toEqual(["drag"]);
  });

  it("answerDrag 一次提交", () => {
    const engine = new PlaybackEngine(playable);
    engine.tick(2000);
    expect(engine.answerDrag("d1", { a: "1", b: "2" })).toBe(true);
    expect(engine.state().assignments).toEqual({ d1: { a: "1", b: "2" } });
  });
});
