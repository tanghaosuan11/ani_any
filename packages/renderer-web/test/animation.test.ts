// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "@aniany/runtime";
import { WebRenderer } from "../src/index";

function renderPlayable(playable: unknown, at: number): HTMLElement {
  const container = document.createElement("div");
  const renderer = new WebRenderer(container);
  const engine = new PlaybackEngine(JSON.stringify(playable));
  renderer.mount(engine);
  engine.seek(at);
  renderer.render(engine);
  return container;
}

describe("WebRenderer 补帧：变换合成", () => {
  it("move 保留内核基础矩阵", () => {
    const container = renderPlayable(
      {
        schemaVersion: "playable/2",
        documentId: "doc",
        theme: { id: "classroom" },
        scene: {
          root: {
            kind: "group",
            children: [
              {
                kind: "transform",
                // 90° 旋转 + 平移 (10,20)
                matrix: { a: 0, b: 1, c: -1, d: 0, e: 10, f: 20 },
                child: { kind: "leaf", id: "s1:n1", shape: { kind: "text", runs: [{ text: "x" }] }, paint: [] },
              },
            ],
          },
        },
        timeline: [
          { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "s1:n1", at: 0, duration: 100 },
          { kind: "move", sceneId: "s1", beatId: "b1", nodeId: "s1:n1", to: { x: 110, y: 20 }, at: 0, duration: 100 },
        ],
        duration: 200,
      },
      50
    );
    const el = container.querySelector(".aniany-transform") as HTMLElement;
    // 基础旋转矩阵保留；e 只增加 move 的 delta = 50。
    expect(el.style.transform).toBe("matrix(0,1,-1,0,60,20)");
  });

  it("rotate 绕 pivot 作用于节点", () => {
    const container = renderPlayable(
      {
        schemaVersion: "playable/2",
        documentId: "doc",
        theme: { id: "classroom" },
        scene: {
          root: {
            kind: "group",
            children: [{ kind: "leaf", id: "s1:n1", shape: { kind: "text", runs: [{ text: "x" }] }, paint: [] }],
          },
        },
        timeline: [
          { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "s1:n1", at: 0, duration: 100 },
          {
            kind: "tween",
            sceneId: "s1",
            beatId: "b1",
            nodeId: "s1:n1",
            property: "rotate",
            pivot: { x: 5, y: 5 },
            keyframes: [
              { at: 0, value: 0 },
              { at: 100, value: 90 },
            ],
          },
        ],
        duration: 200,
      },
      100
    );
    const el = container.querySelector(".aniany-text") as HTMLElement;
    // T(5,5)·R(90°)·T(-5,-5) → matrix(0,1,-1,0,10,0)
    expect(el.style.transform).toBe("matrix(0,1,-1,0,10,0)");
  });
});

describe("WebRenderer 补帧：dash / clip", () => {
  it("dash 设 dasharray", () => {
    const container = renderPlayable(
      {
        schemaVersion: "playable/2",
        documentId: "doc",
        theme: { id: "classroom" },
        scene: {
          root: {
            kind: "group",
            children: [
              {
                kind: "leaf",
                id: "s1:n1",
                shape: { kind: "path", d: "M0 0 H100" },
                paint: [{ kind: "stroke", token: "line.primary", dash: [4, 2] }],
              },
            ],
          },
        },
        timeline: [
          { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "s1:n1", at: 0, duration: 100 },
          {
            kind: "tween",
            sceneId: "s1",
            beatId: "b1",
            nodeId: "s1:n1",
            property: "dashOffset",
            keyframes: [
              { at: 0, value: 0 },
              { at: 100, value: 20 },
            ],
          },
        ],
        duration: 200,
      },
      100
    );
    const path = container.querySelector("path")!;
    expect(path.getAttribute("stroke-dasharray")).toBe("4 2");
    expect(path.getAttribute("stroke-dashoffset")).toBe("20");
  });

  it("group.clip 转成 clip-path", () => {
    const container = renderPlayable(
      {
        schemaVersion: "playable/2",
        documentId: "doc",
        theme: { id: "classroom" },
        scene: {
          root: {
            kind: "group",
            children: [
              {
                kind: "group",
                id: "s1:clip",
                clip: { kind: "rect", size: { width: 100, height: 50 } },
                children: [],
              },
            ],
          },
        },
        timeline: [{ kind: "show", sceneId: "s1", beatId: "b1", nodeId: "s1:clip", at: 0, duration: 100 }],
        duration: 200,
      },
      0
    );
    const el = container.querySelector('[data-id="s1:clip"]') as HTMLElement;
    expect(el.getAttribute("style") ?? "").toContain('clip-path: path("M0 0 H100 V50 H0 Z")');
  });
});

describe("WebRenderer 补帧：描边画出（draw）", () => {
  const playable = {
    schemaVersion: "playable/2",
    documentId: "doc",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        children: [
          {
            kind: "group",
            id: "s1:edge",
            children: [
              { kind: "leaf", shape: { kind: "path", d: "M0 0 L100 0" }, paint: [{ kind: "stroke", token: "line.strong", dash: [6, 4] }] },
              { kind: "leaf", shape: { kind: "path", d: "M100 0 L90 5 L90 -5 Z" }, paint: [{ kind: "fill", token: "line.strong" }] },
            ],
          },
        ],
      },
    },
    timeline: [
      { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "s1:edge", at: 0, duration: 100 },
      { kind: "tween", sceneId: "s1", beatId: "b1", nodeId: "s1:edge", property: "draw", keyframes: [{ at: 0, value: 0 }, { at: 1000, value: 1 }] },
    ],
    duration: 2000,
  };

  it("画到一半时箭头尚未出现", () => {
    const [line, arrow] = [...renderPlayable(playable, 500).querySelectorAll("path")];
    expect(line!.getAttribute("pathLength")).toBe("1");
    expect(Number(line!.getAttribute("stroke-dashoffset"))).toBeCloseTo(0.5);
    expect(arrow!.style.opacity).toBe("0");
  });

  it("画完：恢复原有虚线样式，箭头完全出现", () => {
    const [line, arrow] = [...renderPlayable(playable, 1500).querySelectorAll("path")];
    expect(line!.getAttribute("pathLength")).toBeNull();
    expect(line!.getAttribute("stroke-dasharray")).toBe("6 4");
    expect(arrow!.style.opacity).toBe("1");
  });
});
