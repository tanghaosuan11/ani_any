// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "@aniany/runtime";
import { WebRenderer } from "../src/index";

const playable = JSON.stringify({
  schemaVersion: "playable/2",
  documentId: "doc-1",
  theme: { id: "classroom" },
  scene: {
    root: {
      kind: "group",
      children: [
        {
          kind: "transform",
          matrix: { a: 1, b: 0, c: 0, d: 1, e: 10, f: 20 },
          child: { kind: "leaf", id: "scene-1:n-1", shape: { kind: "text", runs: [{ text: "看这个方程" }] }, paint: [] },
        },
      ],
    },
  },
  timeline: [
    { kind: "show", sceneId: "scene-1", beatId: "b-1", nodeId: "scene-1:n-1", at: 0, duration: 200 },
    { kind: "narration", sceneId: "scene-1", beatId: "b-1", sentenceIndex: 0, at: 0, duration: 500, text: "看这个方程" },
  ],
  duration: 500,
});

describe("WebRenderer", () => {
  it("mount 创建节点（内核 leaf → 文本）", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(playable);
    renderer.mount(engine);

    const el = container.querySelector(".aniany-text");
    expect(el).not.toBeNull();
    expect(el!.textContent).toBe("看这个方程");
  });

  it("render 随播放状态切换可见性", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(playable);
    renderer.mount(engine);

    engine.seek(0);
    renderer.render(engine);
    expect((container.querySelector(".aniany-text") as HTMLElement).style.opacity).toBe("1");
    expect((container.querySelector(".aniany-narration") as HTMLElement).textContent).toBe("看这个方程");
  });
});

describe("WebRenderer 字幕（屏幕空间）", () => {
  it("字幕落底部字幕带，不受相机", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(playable);
    renderer.mount(engine);
    const n = container.querySelector(".aniany-narration") as HTMLElement;
    expect(n.style.position).toBe("absolute");
    expect(n.style.bottom).toBe("3%");
    expect(n.style.textAlign).toBe("center");
    // 字幕不在场景包装层内（不被相机 transform 影响）。
    const wrapper = container.querySelector(".aniany-scene") as HTMLElement;
    expect(wrapper.querySelector(".aniany-narration")).toBeNull();
  });

  it("深色主题用底部遮罩", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const doc = JSON.parse(playable) as { theme: { id: string } };
    doc.theme = { id: "blackboard" };
    const engine = new PlaybackEngine(JSON.stringify(doc));
    renderer.mount(engine);
    const text = container.querySelector(".aniany-narration-text") as HTMLElement;
    const scrim = container.querySelector(".aniany-narration-scrim") as HTMLElement;
    engine.seek(0);
    renderer.render(engine);
    expect(scrim.style.backgroundImage).not.toBe("");
    expect(text.style.background).toBe("");
    expect(scrim.style.display).toBe("");
    engine.seek(500);
    renderer.render(engine);
    expect(scrim.style.display).toBe("none");
  });

  it("长字幕缩到可读字号并换行", () => {
    const doc = JSON.parse(playable) as { viewport?: { width: number; height: number }; timeline: Array<{ text?: string }> };
    doc.viewport = { width: 800, height: 600 };
    doc.timeline[1]!.text = "字".repeat(80);
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(JSON.stringify(doc));
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);
    const n = container.querySelector(".aniany-narration") as HTMLElement;
    const text = container.querySelector(".aniany-narration-text") as HTMLElement;
    expect(parseFloat(n.style.fontSize)).toBeGreaterThanOrEqual(10);
    expect(parseFloat(n.style.fontSize)).toBeLessThan(32);
    expect(n.style.width).toBe("88%");
    expect(text.style.whiteSpace).toBe("normal");
  });

  it("字幕用整块底板，无旁白不显示", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(playable);
    renderer.mount(engine);
    const text = container.querySelector(".aniany-narration-text") as HTMLElement;
    expect(container.querySelector(".aniany-narration-scrim")).toBeNull();
    engine.seek(0);
    renderer.render(engine);
    expect(text.textContent).toBe("看这个方程");
    expect(text.style.background).not.toBe("");
    expect(text.style.padding).not.toBe("");
    expect(text.style.getPropertyValue("box-decoration-break")).toBe("");
    expect(text.style.display).toBe("");
    engine.seek(500);
    renderer.render(engine);
    expect(text.style.display).toBe("none");
  });
});

describe("WebRenderer 文字样式", () => {
  it("style.divider → 文本底部绘制分隔线", () => {
    const p = JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "d",
      theme: { id: "classroom" },
      scene: {
        root: {
          kind: "group",
          children: [
            { kind: "leaf", id: "s:n", shape: { kind: "text", runs: [{ text: "标题" }], style: { divider: true } }, paint: [] },
          ],
        },
      },
      timeline: [{ kind: "show", sceneId: "s", beatId: "b", nodeId: "s:n", at: 0, duration: 100 }],
      duration: 100,
    });
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(p);
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);
    const el = container.querySelector(".aniany-text") as HTMLElement;
    expect(el.style.borderBottom).toContain("2px solid");
    expect(el.style.paddingBottom).toBe("6px");
  });

  it("weight=bold 映射 700", () => {
    const p = JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "d",
      theme: { id: "classroom" },
      scene: {
        root: {
          kind: "group",
          children: [
            { kind: "leaf", id: "s:n", shape: { kind: "text", runs: [{ text: "标题" }], style: { fontSize: 32, weight: "bold" } }, paint: [] },
          ],
        },
      },
      timeline: [{ kind: "show", sceneId: "s", beatId: "b", nodeId: "s:n", at: 0, duration: 100 }],
      duration: 100,
    });
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(p);
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);
    expect((container.querySelector(".aniany-text") as HTMLElement).style.fontWeight).toBe("700");
  });

  it("lineHeight 映射为行高倍数", () => {
    const p = JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "d",
      theme: { id: "classroom" },
      scene: {
        root: {
          kind: "group",
          children: [
            { kind: "leaf", id: "s:a", shape: { kind: "text", runs: [{ text: "甲" }], style: { lineHeight: 1.4 } }, paint: [] },
            { kind: "leaf", id: "s:b", shape: { kind: "text", runs: [{ text: "乙" }] }, paint: [] },
          ],
        },
      },
      timeline: [],
      duration: 100,
    });
    const container = document.createElement("div");
    new WebRenderer(container).mount(new PlaybackEngine(p));
    const [a, b] = [...container.querySelectorAll(".aniany-text")] as HTMLElement[];
    expect(a!.style.lineHeight).toBe("1.4");
    expect(b!.style.lineHeight).toBe("");
  });
});

describe("WebRenderer 相机（先铺路）", () => {  it("字幕在场景包装之外", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(playable);
    renderer.mount(engine);

    const wrapper = container.querySelector(".aniany-scene") as HTMLElement;
    expect(wrapper).not.toBeNull();
    expect(wrapper.querySelector(".aniany-text")).not.toBeNull();
    expect(wrapper.querySelector(".aniany-narration")).toBeNull();
    expect(container.querySelector(".aniany-narration")).not.toBeNull();
  });

  it("有相机时把矩阵作用在场景包装层", () => {
    const camPlayable = JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "doc-cam",
      theme: { id: "classroom" },
      scene: { root: { kind: "group", children: [] } },
      timeline: [],
      duration: 100,
      viewport: { width: 800, height: 600 },
      camera: [{ at: 0, cx: 400, cy: 300, zoom: 2 }],
    });
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(camPlayable);
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);

    const wrapper = container.querySelector(".aniany-scene") as HTMLElement;
    // tx = 800/2 - 400*2 = -400 ; ty = 600/2 - 300*2 = -300
    expect(wrapper.style.transform).toBe("matrix(2,0,0,2,-400,-300)");
  });
});

describe("WebRenderer move 缓动", () => {
  it("easing=easeOut：半程位移 > 线性", () => {
    const p = JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "d",
      theme: { id: "classroom" },
      scene: {
        root: {
          kind: "group",
          children: [
            {
              kind: "transform",
              matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
              child: { kind: "leaf", id: "n", shape: { kind: "text", runs: [{ text: "x" }] }, paint: [] },
            },
          ],
        },
      },
      timeline: [
        { kind: "show", sceneId: "s", beatId: "b", nodeId: "n", at: 0, duration: 100 },
        { kind: "move", sceneId: "s", beatId: "b", nodeId: "n", from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, at: 0, duration: 100, easing: "easeOut" },
      ],
      duration: 100,
    });
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(p);
    renderer.mount(engine);
    engine.seek(50);
    renderer.render(engine);
    const transformEl = container.querySelector(".aniany-transform") as HTMLElement;
    // easeOut(0.5) = 1 - 0.5^3 = 0.875 → x = 87.5（线性会是 50）
    expect(transformEl.style.transform).toContain("87.5");
  });
});

describe("WebRenderer 带 id 的矩形 / 椭圆", () => {
  const boxes = JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "d",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        children: [
          { kind: "leaf", id: "s1:card", shape: { kind: "rect", size: { width: 20, height: 10 } }, paint: [{ kind: "fill", token: "fill.surface" }] },
          { kind: "leaf", id: "s1:dot", shape: { kind: "ellipse", size: { width: 10, height: 10 } }, paint: [{ kind: "gradient", token: "gradient.surface" }] },
        ],
      },
    },
    timeline: [
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:card", at: 0, duration: 0 },
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:dot", at: 0, duration: 0 },
      { kind: "highlight", sceneId: "s1", beatId: "b", nodeId: "s1:card", style: "fill", at: 100, duration: 100 },
    ],
    duration: 500,
  });

  it("高亮叠在填充上，结束后恢复", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(boxes);
    renderer.mount(engine);
    const card = container.querySelector('[data-id="s1:card"]') as HTMLElement;
    const dot = container.querySelector('[data-id="s1:dot"]') as HTMLElement;
    const cardFill = card.style.background;
    const dotGradient = dot.style.background;
    expect(cardFill).not.toBe("");
    expect(dotGradient).toContain("linear-gradient");

    engine.seek(0);
    renderer.render(engine);
    expect(card.style.background).toBe(cardFill);
    expect(dot.style.background).toBe(dotGradient);

    engine.seek(150);
    renderer.render(engine);
    expect(card.style.background).toContain("linear-gradient");
    expect(card.style.background).toContain(cardFill);

    engine.seek(300);
    renderer.render(engine);
    expect(card.style.background).toBe(cardFill);
  });
});

describe("WebRenderer 编组静态 opacity", () => {
  it("编组静态 opacity 与出现值相乘", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(
      JSON.stringify({
        schemaVersion: "playable/2",
        documentId: "d",
        theme: { id: "classroom" },
        scene: { root: { kind: "group", children: [{ kind: "group", id: "s1:g", opacity: 0.5, children: [] }] } },
        timeline: [{ kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:g", at: 100, duration: 0 }],
        duration: 500,
      })
    );
    renderer.mount(engine);
    const group = container.querySelector('[data-id="s1:g"]') as HTMLElement;
    engine.seek(0);
    renderer.render(engine);
    expect(group.style.opacity).toBe("0");
    engine.seek(200);
    renderer.render(engine);
    expect(group.style.opacity).toBe("0.5");
  });
});

describe("WebRenderer 界面层（屏幕空间）", () => {
  const ui = JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "d",
    theme: { id: "classroom" },
    viewport: { width: 800, height: 600 },
    camera: [{ at: 0, cx: 100, cy: 100, zoom: 2 }],
    scene: { root: { kind: "group", id: "scene:s1", children: [] } },
    ui: {
      root: {
        kind: "group",
        children: [
          { kind: "leaf", id: "ui:card", shape: { kind: "text", runs: [{ text: "卡片" }] }, paint: [] },
          { kind: "leaf", id: "ui:entry", shape: { kind: "rect", size: { width: 10, height: 10 } }, paint: [] },
        ],
      },
    },
    interactions: [{ id: "r", kind: "reveal", trigger: "ui:entry", targets: ["ui:card"], freezeAt: 0 }],
    timeline: [
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "ui:card", at: 0, duration: 0 },
      { kind: "hide", sceneId: "s1", beatId: "b", nodeId: "ui:card", at: 100 },
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "ui:entry", at: 100, duration: 0 },
    ],
    duration: 500,
  });

  it("界面层在相机包装层之外：相机矩阵不作用于它", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(ui);
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);
    const uiEl = container.querySelector(".aniany-ui") as HTMLElement;
    const sceneEl = container.querySelector(".aniany-scene") as HTMLElement;
    expect(uiEl).not.toBeNull();
    expect(sceneEl.contains(uiEl)).toBe(false);
    expect(sceneEl.style.transform).not.toBe("");
    expect(uiEl.style.transform).toBe("");
  });

  it("点击触发点切换展开并回调宿主；展开内容再点关闭", () => {
    const container = document.createElement("div");
    const calls: Array<[string, boolean]> = [];
    const renderer = new WebRenderer(container, undefined, { onInteraction: (id, revealed) => calls.push([id, revealed]) });
    const engine = new PlaybackEngine(ui);
    renderer.mount(engine);
    engine.seek(300);
    renderer.render(engine);
    const card = container.querySelector('[data-id="ui:card"]') as HTMLElement;
    const entry = container.querySelector('[data-id="ui:entry"]') as HTMLElement;
    expect(card.style.opacity).toBe("0");
    entry.click();
    expect(card.style.opacity).toBe("1");
    expect(card.style.pointerEvents).toBe("auto");
    card.click();
    expect(card.style.opacity).toBe("0");
    expect(calls).toEqual([["r", true], ["r", false]]);
  });

  it("命中区域按 runtime 判定，区域外不响应", () => {
    const withAreas = JSON.parse(ui) as { interactions: Array<Record<string, unknown>> };
    withAreas.interactions[0]!.hitAreas = {
      trigger: { x: 0, y: 0, width: 10, height: 10, space: "screen" },
      targets: [{ x: 100, y: 100, width: 200, height: 100, space: "screen" }],
    };
    const container = document.createElement("div");
    const calls: Array<[string, boolean]> = [];
    const renderer = new WebRenderer(container, undefined, { onInteraction: (id, revealed) => calls.push([id, revealed]) });
    const engine = new PlaybackEngine(JSON.stringify(withAreas));
    renderer.mount(engine);
    engine.seek(300);
    renderer.render(engine);
    const card = container.querySelector('[data-id="ui:card"]') as HTMLElement;
    const entry = container.querySelector('[data-id="ui:entry"]') as HTMLElement;
    expect(entry.dataset.interactive).toBe("true");
    const clickAt = (x: number, y: number) => container.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true }));

    clickAt(50, 50);
    expect(calls).toEqual([]);
    clickAt(5, 5);
    expect(card.style.opacity).toBe("1");
    clickAt(150, 150);
    expect(card.style.opacity).toBe("0");
    expect(calls).toEqual([["r", true], ["r", false]]);

    // 重新挂载不会重复绑定监听。
    renderer.mount(engine);
    engine.seek(300);
    renderer.render(engine);
    clickAt(5, 5);
    expect(calls).toEqual([["r", true], ["r", false], ["r", true]]);
  });
});

describe("WebRenderer 路径叶子（压平后的公式 / 示意图）", () => {
  const paths = JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "d",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        children: [
          { kind: "leaf", id: "s1:glyph", shape: { kind: "path", d: "M0 0L10 10L0 10Z" }, paint: [{ kind: "fill", token: "text.primary" }] },
          { kind: "leaf", id: "s1:wire", shape: { kind: "path", d: "M0 0L10 0" }, paint: [{ kind: "stroke", token: "line.strong" }] },
        ],
      },
    },
    timeline: [
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:glyph", at: 0, duration: 0 },
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:wire", at: 0, duration: 0 },
      { kind: "highlight", sceneId: "s1", beatId: "b", nodeId: "s1:glyph", style: "underline", at: 100, duration: 100 },
    ],
    duration: 500,
  });

  function mount() {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(paths);
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);
    return { container, renderer, engine };
  }

  it("纯填充路径不补描边", () => {
    const { container } = mount();
    expect(container.querySelector('[data-id="s1:glyph"] path')!.getAttribute("stroke")).toBe("none");
  });

  it("有描边的路径用主题色", () => {
    const { container } = mount();
    expect(container.querySelector('[data-id="s1:wire"] path')!.getAttribute("stroke")).toBe("#3a4050");
  });

  it("高亮只改既有画法并恢复", () => {
    const { container, renderer, engine } = mount();
    const glyph = container.querySelector('[data-id="s1:glyph"] path')!;
    expect(glyph.getAttribute("fill")).toBe("#1f2430");

    engine.seek(150);
    renderer.render(engine);
    expect(glyph.getAttribute("fill")).toBe("#e2771d");
    expect(glyph.getAttribute("stroke")).toBe("none");

    engine.seek(300);
    renderer.render(engine);
    expect(glyph.getAttribute("fill")).toBe("#1f2430");
  });
});

describe("WebRenderer underline 高亮", () => {
  const underlined = JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "d",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        children: [
          { kind: "leaf", id: "s1:t", shape: { kind: "text", runs: [{ text: "变化项" }] }, paint: [{ kind: "fill", token: "text.primary" }] },
          {
            kind: "leaf",
            id: "s1:title",
            shape: { kind: "text", runs: [{ text: "带分隔线的标题" }], style: { divider: true } },
            paint: [{ kind: "fill", token: "accent.primary" }],
          },
        ],
      },
    },
    timeline: [
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:t", at: 0, duration: 0 },
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:title", at: 0, duration: 0 },
      { kind: "highlight", sceneId: "s1", beatId: "b", nodeId: "s1:t", style: "underline", at: 100, duration: 100 },
      { kind: "highlight", sceneId: "s1", beatId: "b", nodeId: "s1:title", style: "underline", at: 100, duration: 100 },
    ],
    duration: 500,
  });

  it("下划线不覆盖分隔线", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(underlined);
    renderer.mount(engine);
    const text = container.querySelector('[data-id="s1:t"]') as HTMLElement;
    const title = container.querySelector('[data-id="s1:title"]') as HTMLElement;

    engine.seek(150);
    renderer.render(engine);
    expect(text.style.textDecoration).toBe("underline");
    expect(text.style.textDecorationColor).toBe("#e2771d");
    expect(title.style.textDecoration).toBe("underline");
    expect(title.style.borderBottom).toContain("solid");

    engine.seek(300);
    renderer.render(engine);
    expect(text.style.textDecoration).toBe("");
  });
});

describe("WebRenderer 选择题", () => {
  const choice = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "choice",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 3000,
    viewport: { width: 800, height: 600 },
    interactions: [
      {
        id: "c1",
        kind: "choice",
        schemaVersion: "choice/1",
        feature: "interaction.choice",
        payload: {
          options: [
            { id: "a", correct: false, hitArea: { x: 100, y: 100, width: 100, height: 40, space: "world" } },
            { id: "b", correct: true, hitArea: { x: 100, y: 160, width: 100, height: 40, space: "world" } },
          ],
          correct: ["b"],
          multiple: false,
          pauseAt: 1000,
        },
      },
    ],
  });

  it("点击选项提交并画反馈", () => {
    const container = document.createElement("div");
    const calls: Array<[string, string[], boolean]> = [];
    const renderer = new WebRenderer(container, undefined, { onChoice: (id, selected, correct) => calls.push([id, selected, correct]) });
    const engine = new PlaybackEngine(choice);
    renderer.mount(engine);
    engine.seek(1000);
    renderer.render(engine);
    container.dispatchEvent(new MouseEvent("click", { clientX: 120, clientY: 180, bubbles: true }));
    expect(engine.choiceState("c1")).toMatchObject({ selected: ["b"], submitted: true, correct: true });
    expect(calls).toEqual([["c1", ["b"], true]]);
    const layer = container.querySelector(".aniany-choice-feedback") as HTMLElement;
    expect(layer.children).toHaveLength(1);
    const badge = container.querySelector(".aniany-choice-status-badge") as HTMLElement | null;
    expect(badge?.textContent).toBe("✓");
  });

  it("答错显示叉号", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(choice);
    renderer.mount(engine);
    engine.seek(1000);
    renderer.render(engine);
    container.dispatchEvent(new MouseEvent("click", { clientX: 120, clientY: 120, bubbles: true }));
    expect(engine.choiceState("c1")).toMatchObject({ selected: ["a"], submitted: true, correct: false });
    const badge = container.querySelector(".aniany-choice-status-badge") as HTMLElement | null;
    expect(badge?.textContent).toBe("✗");
  });

  it("有状态层时只切可见性", () => {
    const doc = JSON.stringify({
      schemaVersion: "playable/3",
      documentId: "choice-layers",
      theme: { id: "classroom" },
      scene: {
        root: {
          kind: "group",
          children: ["a-wrong", "b-correct"].map((id) => ({
            kind: "leaf",
            id,
            shape: { kind: "rect", size: { width: 100, height: 40 } },
            paint: [{ kind: "fill", token: "interaction.state.correctFill" }],
          })),
        },
      },
      timeline: [],
      duration: 3000,
      viewport: { width: 800, height: 600 },
      interactions: [
        {
          id: "c1",
          kind: "choice",
          schemaVersion: "choice/1",
          feature: "interaction.choice",
          payload: {
            options: [
              {
                id: "a",
                correct: false,
                hitArea: { x: 100, y: 100, width: 100, height: 40, space: "world" },
                states: { selected: "a-selected", correct: "a-correct", wrong: "a-wrong" },
              },
              {
                id: "b",
                correct: true,
                hitArea: { x: 100, y: 160, width: 100, height: 40, space: "world" },
                states: { selected: "b-selected", correct: "b-correct", wrong: "b-wrong" },
              },
            ],
            correct: ["b"],
            multiple: false,
            pauseAt: 1000,
          },
        },
      ],
    });
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    engine.seek(1000);
    renderer.render(engine);
    container.dispatchEvent(new MouseEvent("click", { clientX: 120, clientY: 180, bubbles: true }));
    renderer.render(engine);
    expect((container.querySelector(".aniany-choice-feedback") as HTMLElement).children).toHaveLength(0);
    expect((container.querySelector('[data-id="b-correct"]') as HTMLElement).style.opacity).toBe("1");
    expect((container.querySelector('[data-id="a-wrong"]') as HTMLElement).style.opacity).toBe("0");
  });

  it("答错时补出正确项", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(choice);
    renderer.mount(engine);
    engine.seek(1000);
    renderer.render(engine);
    container.dispatchEvent(new MouseEvent("click", { clientX: 120, clientY: 120, bubbles: true }));
    expect(engine.choiceState("c1")?.correct).toBe(false);
    const layer = container.querySelector(".aniany-choice-feedback") as HTMLElement;
    expect(layer.children).toHaveLength(2);
  });
});

describe("WebRenderer 多选题", () => {
  const multi = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "multi",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 3000,
    viewport: { width: 800, height: 600 },
    interactions: [
      {
        id: "m1",
        kind: "choice",
        schemaVersion: "choice/1",
        feature: "interaction.choice",
        payload: {
          options: [
            { id: "a", correct: true, hitArea: { x: 100, y: 100, width: 100, height: 40, space: "world" } },
            { id: "b", correct: true, hitArea: { x: 100, y: 160, width: 100, height: 40, space: "world" } },
            { id: "c", correct: false, hitArea: { x: 100, y: 220, width: 100, height: 40, space: "world" } },
          ],
          correct: ["a", "b"],
          multiple: true,
          pauseAt: 1000,
        },
      },
    ],
  });

  it("多选切换后点提交", () => {
    const container = document.createElement("div");
    const calls: Array<[string, string[], boolean]> = [];
    const renderer = new WebRenderer(container, undefined, { onChoice: (id, selected, correct) => calls.push([id, selected, correct]) });
    const engine = new PlaybackEngine(multi);
    renderer.mount(engine);
    engine.tick(2000);
    renderer.render(engine);
    container.dispatchEvent(new MouseEvent("click", { clientX: 120, clientY: 120, bubbles: true }));
    container.dispatchEvent(new MouseEvent("click", { clientX: 120, clientY: 180, bubbles: true }));
    expect(engine.choiceState("m1")?.selected).toEqual(["a", "b"]);
    expect(container.querySelectorAll(".aniany-choice-feedback > div")).toHaveLength(2);
    const submit = Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "提交") as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    submit.click();
    expect(engine.choiceState("m1")).toMatchObject({ submitted: true, correct: true });
    expect(calls).toEqual([["m1", ["a", "b"], true]]);
    expect(container.querySelectorAll(".aniany-choice-feedback > div")).toHaveLength(2);
  });

  it("跳过不显示反馈", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(multi);
    renderer.mount(engine);
    engine.tick(2000);
    renderer.render(engine);
    const skip = Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "跳过") as HTMLButtonElement;
    skip.click();
    expect(engine.choiceState("m1")?.submitted).toBe(true);
    expect(engine.paused).toBe(false);
    expect(container.querySelectorAll(".aniany-choice-feedback > div")).toHaveLength(0);
  });
});

describe("WebRenderer 参数化与滑块", () => {
  const doc = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "slider",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        children: [
          {
            kind: "leaf",
            id: "n-1",
            shape: { kind: "path", d: "M0 0 L10 10" },
            paint: [{ kind: "stroke", token: "line.strong", width: 2 }],
          },
        ],
      },
    },
    timeline: [],
    duration: 2000,
    interactions: [
      {
        id: "s1",
        kind: "slider",
        schemaVersion: "slider/1",
        feature: "interaction.slider",
        payload: {
          parameter: "a",
          min: 0,
          max: 1,
          step: 0.5,
          value: 0.5,
          targetNodeId: "n-1",
          track: { x: 0, y: 100, width: 200, height: 20, space: "screen" },
        },
      },
    ],
    parametric: {
      "n-1": {
        kind: "baked",
        parameter: "a",
        samples: [
          { parameter: 0, path: "M0 0 L10 10" },
          { parameter: 1, path: "M0 0 L20 20" },
        ],
      },
    },
  });

  const pathOf = (container: HTMLElement) => container.querySelector('[data-id="n-1"] path')!.getAttribute("d");

  it("按参数取插值路径", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    renderer.render(engine);
    expect(pathOf(container)).toBe("M0 0 L15 15");
    expect(container.querySelectorAll(".aniany-slider > *")).toHaveLength(3);
  });

  it("拖动滑块改变参数与路径", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    renderer.render(engine);
    container.dispatchEvent(new MouseEvent("pointerdown", { clientX: 0, clientY: 110, bubbles: true }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 200, clientY: 110, bubbles: true }));
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    expect(engine.parameter("a")).toBe(1);
    expect(pathOf(container)).toBe("M0 0 L20 20");
  });

  it("滑块支持方向键与 aria", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    renderer.render(engine);
    const thumb = container.querySelector('[data-slider="a"]') as HTMLElement;
    expect(thumb.getAttribute("role")).toBe("slider");
    expect(thumb.getAttribute("aria-valuenow")).toBe("0.5");
    thumb.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(engine.parameter("a")).toBe(1);
  });
});

describe("WebRenderer 作答暂停隐藏浮层", () => {
  const doc = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "pause",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        id: "scene:s1",
        children: [
          { kind: "group", id: "s1:ov", children: [{ kind: "leaf", id: "s1:ov#t", shape: { kind: "text", runs: [{ text: "浮层" }] }, paint: [] }] },
          { kind: "leaf", id: "s1:board", shape: { kind: "rect", size: { width: 100, height: 40 } }, paint: [] },
        ],
      },
    },
    timeline: [
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:ov", at: 0, duration: 0 },
      { kind: "show", sceneId: "s1", beatId: "b", nodeId: "s1:board", at: 0, duration: 0 },
      { kind: "tween", sceneId: "s1", beatId: "b", nodeId: "scene:s1", property: "opacity", keyframes: [{ at: 0, value: 0.2 }] },
    ],
    duration: 3000,
    interactions: [
      {
        id: "c1",
        kind: "choice",
        schemaVersion: "choice/1",
        feature: "interaction.choice",
        payload: {
          options: [
            { id: "a", correct: false, hitArea: { x: 0, y: 0, width: 100, height: 40, space: "screen" } },
            { id: "b", correct: true, hitArea: { x: 0, y: 60, width: 100, height: 40, space: "screen" } },
          ],
          correct: ["b"],
          multiple: false,
          pauseAt: 1000,
          hideWhenPaused: ["s1:ov"],
          undimWhenPaused: ["scene:s1"],
        },
      },
    ],
  });

  it("暂停时隐藏浮层并恢复亮度，提交后恢复", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    engine.tick(2000);
    renderer.render(engine);
    const overlay = container.querySelector('[data-id="s1:ov"]') as HTMLElement;
    const scene = container.querySelector('[data-id="scene:s1"]') as HTMLElement;
    expect(overlay.style.opacity).toBe("0");
    expect(scene.style.opacity).toBe("1");

    container.dispatchEvent(new MouseEvent("click", { clientX: 50, clientY: 80, bubbles: true }));
    renderer.render(engine);
    expect(engine.choiceState("c1")?.submitted).toBe(true);
    expect(scene.style.opacity).toBe("0.2");
    expect(overlay.style.opacity).toBe("1");
  });
});

describe("WebRenderer 填空题", () => {
  const doc = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "fill",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 5000,
    interactions: [
      {
        id: "f1",
        kind: "fill",
        schemaVersion: "fill/1",
        feature: "interaction.fill",
        payload: { input: "number", answers: ["2"], tolerance: 0.1, pauseAt: 1000, label: "x =" },
      },
    ],
  });

  it("输入答案并提交，反馈保留一会儿", () => {
    const container = document.createElement("div");
    const calls: Array<[string, string, boolean]> = [];
    const renderer = new WebRenderer(container, undefined, { onFill: (id, value, correct) => calls.push([id, value, correct]) });
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    engine.tick(2000);
    renderer.render(engine);
    const input = container.querySelector(".aniany-choice-actions input") as HTMLInputElement;
    expect(input.type).toBe("number");
    input.value = "2";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const submit = Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "提交") as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    submit.click();
    expect(engine.fillState("f1")).toMatchObject({ value: "2", submitted: true, correct: true });
    expect(calls).toEqual([["f1", "2", true]]);
    const panel = container.querySelector(".aniany-choice-actions > div") as HTMLElement;
    expect(panel.style.border).toContain("46, 157, 91");

    engine.tick(2500);
    renderer.render(engine);
    expect(container.querySelector(".aniany-choice-actions > div")).toBeNull();
  });

  it("显示单位与符号键盘", () => {
    const unitDoc = JSON.stringify({
      schemaVersion: "playable/3",
      documentId: "fill-unit",
      theme: { id: "classroom" },
      scene: { root: { kind: "group", children: [] } },
      timeline: [],
      duration: 5000,
      interactions: [
        {
          id: "f1",
          kind: "fill",
          schemaVersion: "fill/1",
          feature: "interaction.fill",
          payload: { input: "text", answers: ["x > 2"], pauseAt: 1000, label: "答案", unit: "m", keypad: true },
        },
      ],
    });
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(unitDoc);
    renderer.mount(engine);
    engine.seek(1000);
    renderer.render(engine);
    expect(container.textContent).toContain("m");
    const input = container.querySelector(".aniany-choice-actions input") as HTMLInputElement;
    const greater = Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === ">") as HTMLButtonElement;
    greater.click();
    expect(input.value).toBe(">");
    expect(input.disabled).toBe(false);
  });

  it("多空填空逐空提交", () => {
    const multi = JSON.stringify({
      schemaVersion: "playable/3",
      documentId: "fill-multi",
      theme: { id: "classroom" },
      scene: { root: { kind: "group", children: [] } },
      timeline: [],
      duration: 5000,
      interactions: [
        {
          id: "f1",
          kind: "fill",
          schemaVersion: "fill/1",
          feature: "interaction.fill",
          payload: {
            blanks: [
              { id: "x", label: "x =", input: "number", answers: ["3"] },
              { id: "y", label: "y =", input: "number", answers: ["2"] },
            ],
            scoring: "partial",
            pauseAt: 1000,
            label: "最终答案",
          },
        },
      ],
    });
    const container = document.createElement("div");
    const calls: Array<[string, Record<string, string>, boolean]> = [];
    const renderer = new WebRenderer(container, undefined, { onFillBlanks: (id, values, correct) => calls.push([id, values, correct]) });
    const engine = new PlaybackEngine(multi);
    renderer.mount(engine);
    engine.seek(1000);
    renderer.render(engine);
    const inputs = Array.from(container.querySelectorAll(".aniany-choice-actions input")) as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    const submit = Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "提交") as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    inputs[0]!.value = "3";
    inputs[0]!.dispatchEvent(new Event("input", { bubbles: true }));
    inputs[1]!.value = "4";
    inputs[1]!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(submit.disabled).toBe(false);
    submit.click();
    expect(engine.fillBlanksState("f1")?.correct).toBe(false);
    expect(calls).toEqual([["f1", { x: "3", y: "4" }, false]]);
    expect(container.textContent).toContain("✗");
    expect(container.textContent).toContain("答对 1/2");
  });

  it("答错显示错误边框", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    engine.tick(2000);
    renderer.render(engine);
    const input = container.querySelector(".aniany-choice-actions input") as HTMLInputElement;
    input.value = "3";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    (Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "提交") as HTMLButtonElement).click();
    const panel = container.querySelector(".aniany-choice-actions > div") as HTMLElement;
    expect(panel.style.border).toContain("208, 69, 58");
  });
});

describe("WebRenderer 自由文字", () => {
  const doc = JSON.stringify({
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
        payload: { label: "理由", placeholder: "写下来", multiline: true, minLength: 5, pauseAt: 1000 },
      },
    ],
  });

  it("多行输入提交后保留文本", () => {
    const container = document.createElement("div");
    const calls: Array<[string, string]> = [];
    const renderer = new WebRenderer(container, undefined, { onText: (id, value) => calls.push([id, value]) });
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    engine.seek(1000);
    renderer.render(engine);
    const input = container.querySelector(".aniany-choice-actions textarea") as HTMLTextAreaElement;
    expect(input.placeholder).toBe("写下来");
    const submit = Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "提交") as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    input.value = "力改变运动状态";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(submit.disabled).toBe(false);
    submit.click();
    expect(engine.textState("t1")).toEqual({ value: "力改变运动状态", submitted: true });
    expect(calls).toEqual([["t1", "力改变运动状态"]]);
  });
});

describe("WebRenderer 配对题", () => {
  const doc = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "match",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 5000,
    interactions: [
      {
        id: "m1",
        kind: "match",
        schemaVersion: "match/1",
        feature: "interaction.match",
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

  it("点选条目和目标后提交判对", () => {
    const container = document.createElement("div");
    const calls: Array<[string, Record<string, string>, boolean]> = [];
    const renderer = new WebRenderer(container, undefined, { onMatch: (id, assignments, correct) => calls.push([id, assignments, correct]) });
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    engine.tick(2000);
    renderer.render(engine);
    (container.querySelector('[data-match-item="a"]') as HTMLButtonElement).click();
    (container.querySelector('[data-match-target="1"]') as HTMLButtonElement).click();
    (container.querySelector('[data-match-item="b"]') as HTMLButtonElement).click();
    (container.querySelector('[data-match-target="2"]') as HTMLButtonElement).click();
    expect(engine.matchState("m1")?.assignments).toEqual({ a: "1", b: "2" });
    const submit = Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "提交") as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    submit.click();
    expect(engine.matchState("m1")).toMatchObject({ submitted: true, correct: true });
    expect(calls).toEqual([["m1", { a: "1", b: "2" }, true]]);
    const panel = container.querySelector("[data-match-panel]") as HTMLElement;
    expect(panel.style.border).toContain("46, 157, 91");
  });

  it("错误映射显示错误反馈", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container);
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    engine.tick(2000);
    renderer.render(engine);
    (container.querySelector('[data-match-item="a"]') as HTMLButtonElement).click();
    (container.querySelector('[data-match-target="2"]') as HTMLButtonElement).click();
    (container.querySelector('[data-match-item="b"]') as HTMLButtonElement).click();
    (container.querySelector('[data-match-target="1"]') as HTMLButtonElement).click();
    (Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "提交") as HTMLButtonElement).click();
    expect(engine.matchState("m1")?.correct).toBe(false);
    const panel = container.querySelector("[data-match-panel]") as HTMLElement;
    expect(panel.style.border).toContain("208, 69, 58");
  });
});

describe("WebRenderer 拖拽题", () => {
  const doc = JSON.stringify({
    schemaVersion: "playable/3",
    documentId: "drag",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 5000,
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

  it("拖拽条目到目标后提交", () => {
    const container = document.createElement("div");
    const calls: Array<[string, Record<string, string>, boolean]> = [];
    const renderer = new WebRenderer(container, undefined, { onDrag: (id, assignments, correct) => calls.push([id, assignments, correct]) });
    const engine = new PlaybackEngine(doc);
    renderer.mount(engine);
    engine.tick(2000);
    renderer.render(engine);
    expect(container.querySelector("[data-drag-panel]")).not.toBeNull();
    const data = new Map<string, string>();
    const dataTransfer = { setData: (key: string, value: string) => data.set(key, value), getData: (key: string) => data.get(key) ?? "" };
    const chipA = container.querySelector('[data-match-item="a"]') as HTMLElement;
    expect(chipA.draggable).toBe(true);
    const start = new Event("dragstart", { bubbles: true });
    Object.defineProperty(start, "dataTransfer", { value: dataTransfer });
    chipA.dispatchEvent(start);
    const drop = new Event("drop", { bubbles: true });
    Object.defineProperty(drop, "dataTransfer", { value: dataTransfer });
    (container.querySelector('[data-match-target="1"]') as HTMLElement).dispatchEvent(drop);
    expect(engine.dragState("d1")?.assignments).toEqual({ a: "1" });

    engine.assignDrag("d1", "b", "2");
    renderer.render(engine);
    (Array.from(container.querySelectorAll(".aniany-choice-actions button")).find((button) => button.textContent === "提交") as HTMLButtonElement).click();
    expect(engine.dragState("d1")).toMatchObject({ submitted: true, correct: true });
    expect(calls).toEqual([["d1", { a: "1", b: "2" }, true]]);
  });
});
