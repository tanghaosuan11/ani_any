import { describe, expect, it } from "vitest";
import { SessionStore } from "../../apps/debugger/src/session/store";
import { readLocationSession, sessionHash } from "../../apps/debugger/src/session/url";

function tabOf(store: SessionStore) {
  const tab = store.active();
  if (!tab) throw new Error("没有活动标签");
  return tab;
}

describe("会话状态", () => {
  it("open 同 run 保留节点选择", () => {
    const store = new SessionStore();
    store.open("run", "a", { stageId: "compile" });
    store.focus(tabOf(store).id, { node: "n1" });
    store.open("run", "a");
    expect(tabOf(store).focus.node).toBe("n1");
  });

  it("open 新 run 替换成单标签", () => {
    const store = new SessionStore();
    store.open("run", "a", { stageId: "compile" });
    store.open("run", "b", { stageId: "direction" });
    expect(store.getSnapshot().tabs).toHaveLength(1);
    expect(tabOf(store).runId).toBe("b");
  });

  it("切阶段写入 history，back 回到上一阶段", () => {
    const store = new SessionStore();
    store.open("run", "a", { stageId: "compile" });
    store.focus(tabOf(store).id, { stageId: "direction" });
    store.back(tabOf(store).id);
    expect(tabOf(store).focus.stageId).toBe("compile");
  });

  it("filters 跨标签继承", () => {
    const store = new SessionStore();
    store.open("run", "a");
    store.setFilters(tabOf(store).id, { search: "天空" });
    store.open("run", "b");
    expect(tabOf(store).filters.search).toBe("天空");
  });

  it("再次钉住同一产物即取消", () => {
    const store = new SessionStore();
    store.open("run", "a");
    const pin = {
      sourceId: "run",
      runId: "a",
      stageId: "knowledge",
      ref: { kind: "knowledge-pack", schemaVersion: "1", contentHash: "h1", storageKey: "knowledge-pack/h1", producerStageId: "knowledge" },
      pinnedAt: "2026-11-16T00:00:00.000Z",
    };
    store.pin(tabOf(store).id, pin);
    expect(tabOf(store).pins).toHaveLength(1);
    store.pin(tabOf(store).id, pin);
    expect(tabOf(store).pins).toHaveLength(0);
  });
});

describe("URL 序列化", () => {
  it("hash 往返保留 run/stage/node/panel/t", () => {
    const store = new SessionStore();
    store.open("run", "r1", { stageId: "compile", node: "n1", panel: "nodes", time: 1200 });
    const restored = readLocationSession(sessionHash(tabOf(store), 1200));
    expect(restored.runId).toBe("r1");
    expect(restored.focus).toEqual({ stageId: "compile", node: "n1", panel: "nodes", time: 1200 });
  });

  it("空 focus 只写 run", () => {
    const store = new SessionStore();
    store.open("run", "r1");
    expect(sessionHash(tabOf(store))).toBe("#run=r1");
  });
});
