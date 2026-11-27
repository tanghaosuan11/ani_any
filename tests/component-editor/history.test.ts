import { describe, expect, it } from "vitest";
import { commit, createHistory, dirty, redo, undo } from "../../apps/component-editor/src/history";

describe("编辑历史", () => {
  it("提交后可撤销重做", () => {
    let history = createHistory({ text: "a" });
    history = commit(history, { text: "b" });
    history = undo(history);
    expect(history.present).toEqual({ text: "a" });
    history = redo(history);
    expect(history.present).toEqual({ text: "b" });
  });

  it("新提交清空重做栈", () => {
    const history = commit(undo(commit(createHistory(1), 2)), 3);
    expect(history.present).toBe(3);
    expect(history.future).toEqual([]);
  });

  it("历史条数有上限", () => {
    let history = createHistory(0);
    for (let value = 1; value <= 5; value++) history = commit(history, value, 3);
    expect(history.past).toEqual([2, 3, 4]);
  });

  it("空历史撤销不变", () => {
    const history = createHistory({});
    expect(undo(history)).toBe(history);
    expect(redo(history)).toBe(history);
  });

  it("dirty 只看内容", () => {
    const baseline = JSON.stringify({ a: 1 });
    expect(dirty({ a: 1 }, baseline)).toBe(false);
    expect(dirty({ a: 2 }, baseline)).toBe(true);
  });
});
