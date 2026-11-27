import { describe, expect, it } from "vitest";
import { diffValues, type Change } from "@aniany/debug-core";

function run(before: unknown, after: unknown): Change[] {
  const out: Change[] = [];
  diffValues(before, after, "", out);
  return out;
}

describe("payload 结构 diff", () => {
  it("列出叶子级改值", () => {
    const changes = run({ a: 1, b: "x" }, { a: 2, b: "x" });
    expect(changes).toEqual([{ path: "a", kind: "changed", before: "1", after: "2" }]);
  });

  it("标记新增与删除", () => {
    const changes = run({ a: 1 }, { b: 2 });
    expect(changes.map((change) => `${change.path}:${change.kind}`)).toEqual(["a:removed", "b:added"]);
  });

  it("数组按下标逐个比", () => {
    const changes = run({ list: [1, 2] }, { list: [1, 3] });
    expect(changes.map((change) => change.path)).toEqual(["list[1]"]);
  });

  it("跳过 playable 长串", () => {
    const changes = run({ playable: "a", other: 1 }, { playable: "b", other: 1 });
    expect(changes).toEqual([]);
  });

  it("同一对象不产生变化", () => {
    const value = { a: { b: [1, 2] } };
    expect(run(value, value)).toEqual([]);
  });
});
