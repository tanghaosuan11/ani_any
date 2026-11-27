// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "@aniany/runtime";
import { WebRenderer } from "../src/index";

/**
 * 逐帧差量渲染的两条语义：结果必须与整帧重刷一致；同一时刻重复渲染不碰 DOM。
 */

const playable = JSON.stringify({
  schemaVersion: "playable/2",
  documentId: "doc-incremental",
  theme: { id: "classroom" },
  scene: {
    root: {
      kind: "group",
      children: [
        { kind: "leaf", id: "a", shape: { kind: "text", runs: [{ text: "第一行" }] }, paint: [{ kind: "fill", token: "text.primary" }] },
        { kind: "leaf", id: "b", shape: { kind: "text", runs: [{ text: "第二行" }] }, paint: [{ kind: "fill", token: "text.primary" }] },
        {
          kind: "group",
          id: "g",
          opacity: 0.5,
          children: [{ kind: "leaf", id: "c", shape: { kind: "text", runs: [{ text: "卡片内文字" }] }, paint: [] }],
        },
      ],
    },
  },
  timeline: [
    { kind: "show", sceneId: "s-1", beatId: "b-1", nodeId: "a", at: 0, duration: 400, fade: 200 },
    { kind: "show", sceneId: "s-1", beatId: "b-1", nodeId: "b", at: 300, duration: 400, fade: 200 },
    { kind: "highlight", sceneId: "s-1", beatId: "b-1", nodeId: "a", style: "underline", at: 500, duration: 300 },
    { kind: "hide", sceneId: "s-1", beatId: "b-1", nodeId: "b", at: 700, fade: 100 },
    { kind: "narration", sceneId: "s-1", beatId: "b-1", sentenceIndex: 0, at: 0, duration: 1000, text: "第一句" },
  ],
  duration: 1000,
});

/** 渐变 id 是全局自增的，两个渲染器实例天然不同；比对前抹掉。 */
const normalize = (html: string): string => html.replace(/grad-\d+/g, "grad-N");

/** 从 0 逐帧推进到 time（模拟播放）。 */
function playTo(time: number): HTMLElement {
  const container = document.createElement("div");
  const renderer = new WebRenderer(container);
  const engine = new PlaybackEngine(playable);
  renderer.mount(engine);
  for (let t = 0; t <= time; t += 25) {
    engine.seek(t);
    renderer.render(engine);
  }
  engine.seek(time);
  renderer.render(engine);
  return container;
}

/** 直接跳到 time 渲染一次（相当于整帧重刷）。 */
function renderOnce(time: number): HTMLElement {
  const container = document.createElement("div");
  const renderer = new WebRenderer(container);
  const engine = new PlaybackEngine(playable);
  renderer.mount(engine);
  engine.seek(time);
  renderer.render(engine);
  return container;
}

describe("逐帧差量渲染", () => {
  for (const time of [150, 350, 600, 750, 950]) {
    it(`t=${time}ms：增量渲染与整帧重刷结果一致`, () => {
      expect(normalize(playTo(time).innerHTML)).toBe(normalize(renderOnce(time).innerHTML));
    });
  }

  it("同一时刻重复渲染不改变 DOM", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(playable);
    renderer.mount(engine);
    engine.seek(600);
    renderer.render(engine);
    const first = container.innerHTML;
    renderer.render(engine);
    renderer.render(engine);
    expect(container.innerHTML).toBe(first);
  });

  it("空转帧不重写已应用的值，值真的变了才写", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(playable);
    renderer.mount(engine);
    engine.seek(950);
    renderer.render(engine);

    const group = container.querySelector('[data-id="g"]') as HTMLElement;
    expect(group.style.opacity).toBe("0.5");

    // 人为改掉再渲染同一时刻：差量实现认为它没变，不会覆盖回去 —— 证明空转帧没有 DOM 写入。
    group.style.opacity = "0.42";
    renderer.render(engine);
    expect(group.style.opacity).toBe("0.42");

    // 真的会变的节点（淡入中的 a）：时间推进时必须重新写。
    engine.seek(50);
    renderer.render(engine);
    const fading = (container.querySelector('[data-id="a"]') as HTMLElement).style.opacity;
    engine.seek(150);
    renderer.render(engine);
    expect((container.querySelector('[data-id="a"]') as HTMLElement).style.opacity).not.toBe(fading);
  });
});
