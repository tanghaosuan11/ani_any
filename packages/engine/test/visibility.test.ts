import { describe, expect, it } from "vitest";
import { SceneVisibility } from "../src/visibility";

describe("幕内可见性状态表", () => {
  it("原地替换：新节点出现时上一个淡出", () => {
    const v = new SceneVisibility({ accumulate: false });
    expect(v.enter("a").exits).toEqual([]);
    expect(v.enter("b").exits).toEqual([{ kind: "hide", nodeId: "a", reason: "replace" }]);
  });

  it("累积：不影响已显示节点；累积 + 变淡：上一个变淡", () => {
    const plain = new SceneVisibility({ accumulate: true });
    plain.enter("a");
    expect(plain.enter("b").exits).toEqual([]);
    const dim = new SceneVisibility({ accumulate: true, dimHistory: true });
    dim.enter("a");
    expect(dim.enter("b").exits).toEqual([{ kind: "dim", nodeId: "a" }]);
  });

  it("dimHistory 只在累积时生效", () => {
    const v = new SceneVisibility({ accumulate: false, dimHistory: true });
    v.enter("a");
    expect(v.enter("b").exits).toEqual([{ kind: "hide", nodeId: "a", reason: "replace" }]);
  });

  it("翻页让当前页全部淡出", () => {
    const v = new SceneVisibility({ accumulate: true, dimHistory: true, pageStarts: ["a", "c"] });
    expect(v.enter("a")).toMatchObject({ exits: [], turnsPage: false });
    v.enter("b");
    expect(v.enter("c")).toEqual({
      exits: [
        { kind: "hide", nodeId: "a", reason: "page" },
        { kind: "hide", nodeId: "b", reason: "page" },
      ],
      turnsPage: true,
      pinned: false,
      transient: false,
    });
  });

  it("临时节点不触发退场", () => {
    const v = new SceneVisibility({ accumulate: false, transient: ["tip"] });
    v.enter("a");
    expect(v.enter("tip")).toEqual({ exits: [], turnsPage: false, pinned: false, transient: true });
    // 下一个内容节点替换的是 a，而不是临时节点。
    expect(v.enter("b").exits).toEqual([{ kind: "hide", nodeId: "a", reason: "replace" }]);
  });

  it("常驻节点不触发退场", () => {
    const v = new SceneVisibility({ accumulate: false, pinned: ["title"], pageStarts: ["b"] });
    expect(v.enter("title")).toEqual({ exits: [], turnsPage: false, pinned: true, transient: false });
    expect(v.enter("a").exits).toEqual([]);
    // 翻页只翻走内容节点 a，不翻走标题。
    expect(v.enter("b").exits).toEqual([{ kind: "hide", nodeId: "a", reason: "page" }]);
  });
});
