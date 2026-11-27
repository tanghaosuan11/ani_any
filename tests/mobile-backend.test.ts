import { describe, expect, it } from "vitest";
import { PlaybackEngine, buildFrame, ownTransform, wrapperTransform } from "@aniany/runtime";
import { matrixArray } from "../apps/player-mobile/src/skia/matrix";

const playable = (child: unknown) =>
  JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "d",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [child] } },
    timeline: [],
    duration: 1000,
  });

const WRAPPER = { a: 1, b: 0, c: 0, d: 1, e: 10, f: 20 };

describe("Skia 后端：动画矩阵只作用一次", () => {
  it("包装 leaf 不再自己吃矩阵", () => {
    const engine = new PlaybackEngine(
      playable({
        kind: "transform",
        matrix: WRAPPER,
        child: { kind: "leaf", id: "n1", shape: { kind: "text", runs: [{ text: "九品中正制" }] }, paint: [] },
      })
    );
    const frame = buildFrame(engine);
    expect(wrapperTransform(frame, "n1")).toEqual(WRAPPER);
    expect(ownTransform(frame, "n1", true)).toBeUndefined();
  });

  it("没有包装的 group 自己吃矩阵", () => {
    const engine = new PlaybackEngine(playable({ kind: "group", id: "g1", children: [] }));
    const frame = buildFrame(engine);
    expect(ownTransform(frame, "g1", false)).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    expect(ownTransform(frame, "g1", true)).toBeUndefined();
  });

  it("矩阵按 Skia 的 9 元组顺序展开", () => {
    expect(matrixArray({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 })).toEqual([1, 3, 5, 2, 4, 6, 0, 0, 1]);
  });
});
