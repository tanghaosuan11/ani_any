// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matrixString } from "@aniany/core";
import { PlaybackEngine, buildFrame, ownTransform, wrapperTransform } from "@aniany/runtime";
import { WebRenderer } from "@aniany/renderer-web";

/**
 * 预览后端一致性：两端都从同一份 FramePlan 取数据，规则由 runtime 定义，后端不各写一遍。
 * 当前覆盖「矩阵归属」「不透明度归属」两条，新增后端时沿用同一组断言。
 */

const WRAPPER = { a: 1, b: 0, c: 0, d: 1, e: 10, f: 20 };

const playable = JSON.stringify({
  schemaVersion: "playable/2",
  documentId: "d",
  theme: { id: "classroom" },
  scene: {
    root: {
      kind: "group",
      children: [
        { kind: "transform", matrix: WRAPPER, child: { kind: "leaf", id: "n1", shape: { kind: "text", runs: [{ text: "九品中正制" }] }, paint: [] } },
        {
          kind: "group",
          id: "g1",
          opacity: 0.5,
          children: [{ kind: "leaf", id: "n2", shape: { kind: "text", runs: [{ text: "卡片内文字" }] }, paint: [] }],
        },
      ],
    },
  },
  timeline: [],
  duration: 1000,
});

describe("矩阵归属", () => {
  it("矩阵只在 wrapper，self 没有", () => {
    const frame = buildFrame(new PlaybackEngine(playable));
    expect(frame.wrapper.get("n1")).toEqual(WRAPPER);
    expect(frame.self.has("n1")).toBe(false);
    expect(ownTransform(frame, "n1", true)).toBeUndefined();
    expect(wrapperTransform(frame, "n1")).toEqual(WRAPPER);
  });

  it("Web 矩阵写在包装上", () => {
    const container = document.createElement("div");
    const engine = new PlaybackEngine(playable);
    new WebRenderer(container).mount(engine);
    const wrapper = container.querySelector(".aniany-transform") as HTMLElement;
    const leaf = container.querySelector('[data-id="n1"]') as HTMLElement;
    expect(wrapper.style.transform).toBe(matrixString(WRAPPER));
    expect(leaf.style.transform).toBe("");
  });
});

describe("不透明度归属", () => {
  it("组的静态 opacity 落在组上，子节点不重复乘", () => {
    const container = document.createElement("div");
    const engine = new PlaybackEngine(playable);
    const renderer = new WebRenderer(container);
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);
    expect((container.querySelector('[data-id="g1"]') as HTMLElement).style.opacity).toBe("0.5");
    expect((container.querySelector('[data-id="n2"]') as HTMLElement).style.opacity).toBe("");
  });
});

describe("后端不得绕过共享规则", () => {
  it("Skia 只从两个入口取矩阵", () => {
    const src = readFileSync("apps/player-mobile/src/skia/backend.tsx", "utf8");
    expect(src).not.toMatch(/frame\.(wrapper|self|transforms)\b/);
  });
});
