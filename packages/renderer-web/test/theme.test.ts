// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "@aniany/runtime";
import { WebRenderer } from "../src/index";
import type { Theme } from "../src/theme";

const theme: Theme = {
  resolve(token) {
    return {
      "canvas.background": "rgb(1, 2, 3)",
      "line.strong": "rgb(2, 3, 4)",
      "accent.highlight": "rgb(3, 4, 5)",
      "accent.highlightFill": "rgba(3, 4, 5, 0.2)",
      "narration.color": "rgb(4, 5, 6)",
      "text.primary": "rgb(5, 6, 7)",
      "narration.shadow": "rgb(6, 7, 8) 0px 0px 2px",
    }[token];
  },
  fontSize(token) {
    if (token === "text.label") return 17;
    if (token === "narration") return 12;
    return 21;
  },
  fontFamily() {
    return "TestFont";
  },
};

function playable(uiScale?: number): string {
  return JSON.stringify({
    schemaVersion: "playable/2",
    ...(uiScale !== undefined ? { uiScale } : {}),
    documentId: "theme",
    theme: { id: "classroom" },
    scene: {
      root: {
        kind: "group",
        children: [
          {
            kind: "leaf",
            id: "s1:n1",
            shape: { kind: "text", runs: [{ text: "标签" }], style: { token: "text.label" } },
            paint: [{ kind: "fill", token: "text.primary" }],
          },
          {
            kind: "leaf",
            id: "s1:p1",
            shape: { kind: "path", d: "M0 0 L10 10" },
            paint: [{ kind: "stroke", token: "line.strong", width: 2 }],
          },
        ],
      },
    },
    timeline: [
      { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "s1:n1", at: 0, duration: 100 },
      { kind: "show", sceneId: "s1", beatId: "b1", nodeId: "s1:p1", at: 0, duration: 100 },
      { kind: "highlight", sceneId: "s1", beatId: "b1", nodeId: "s1:p1", style: "box", at: 0, duration: 1000 },
      { kind: "narration", sceneId: "s1", beatId: "b1", sentenceIndex: 0, at: 0, duration: 1000, text: "旁白" },
    ],
    duration: 1000,
  });
}

describe("theme token 收口（不依赖宿主 CSS / 不硬编码）", () => {
  it("颜色字号都来自 theme", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container, theme);
    const engine = new PlaybackEngine(playable());
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);

    expect(container.style.backgroundColor || container.style.background).toContain("rgb(1, 2, 3)");
    // 容器前景色来自 text.primary，公式等继承它。
    expect(container.style.color).toBe("rgb(5, 6, 7)");

    const text = container.querySelector(".aniany-text") as HTMLElement;
    expect(text.style.fontSize).toBe("17px");
    expect(text.style.fontFamily).toBe("TestFont");

    // path 初始 stroke 来自 theme token，高亮时切成 accent.highlight。
    const path = container.querySelector("path")!;
    expect(path.getAttribute("stroke")).toBe("rgb(3, 4, 5)");

    const narration = container.querySelector(".aniany-narration") as HTMLElement;
    expect(narration.style.fontSize).toBe("12px");
    expect(narration.style.color).toContain("rgb(4, 5, 6)");
    expect(narration.style.textShadow).toContain("rgb(6, 7, 8)");
  });

  it("字幕字号按 uiScale 放大", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container, theme);
    const engine = new PlaybackEngine(playable(2));
    renderer.mount(engine);
    const narration = container.querySelector(".aniany-narration") as HTMLElement;
    expect(narration.style.fontSize).toBe("24px");
  });

  it("无高亮时恢复 line.strong", () => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container, theme);
    const engine = new PlaybackEngine(playable());
    renderer.mount(engine);
    engine.seek(0);
    renderer.render(engine);
    const path = container.querySelector("path")!;
    // 先确认高亮，再跳到高亮结束。
    expect(path.getAttribute("stroke")).toBe("rgb(3, 4, 5)");
    engine.seek(1000);
    renderer.render(engine);
    expect(path.getAttribute("stroke")).toBe("rgb(2, 3, 4)");
  });
});

describe("阴影 / 渐变 / 主题预设", () => {
  function paintedPlayable(themeId: string): string {
    return JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "doc",
      theme: { id: themeId },
      scene: {
        root: {
          kind: "group",
          children: [
            {
              kind: "leaf",
              id: "s1:box",
              shape: { kind: "path", d: "M0 0 H10 V10 H0 Z" },
              paint: [{ kind: "fill", token: "fill.soft" }, { kind: "gradient", token: "gradient.surface" }, { kind: "shadow", token: "shadow.soft" }],
            },
            { kind: "leaf", id: "s1:card", shape: { kind: "rect", size: { width: 20, height: 10 } }, paint: [{ kind: "fill", token: "fill.surface" }, { kind: "shadow", token: "shadow.card" }] },
          ],
        },
      },
      timeline: [],
      duration: 100,
    });
  }
  const mount = (themeId: string, explicit?: Theme) => {
    const container = document.createElement("div");
    const renderer = new WebRenderer(container, explicit);
    renderer.mount(new PlaybackEngine(paintedPlayable(themeId)));
    return container;
  };

  it("svg 渐变与 drop-shadow", () => {
    const container = mount("classroom");
    const path = container.querySelector("path")!;
    const id = /^url\(#(.+)\)$/.exec(path.getAttribute("fill")!)![1]!;
    const stops = [...container.querySelectorAll(`#${id} stop`)].map((s) => s.getAttribute("stop-color"));
    expect(stops).toEqual(["#fbf8f1", "#ebe3d2"]);
    expect((path.closest(".aniany-leaf") as HTMLElement).style.filter).toContain("drop-shadow");
    expect((container.querySelector(".aniany-rect") as HTMLElement).style.boxShadow).not.toBe("");
  });

  it("缺 token 退回 fill，不加阴影", () => {
    const container = mount("classroom", theme);
    const path = container.querySelector("path")!;
    expect(path.getAttribute("fill")).not.toMatch(/^url/);
    expect((path.closest(".aniany-leaf") as HTMLElement).style.filter).toBe("");
  });

  it("theme.id 选预设，未知回默认", () => {
    expect(mount("blackboard").style.background).not.toBe(mount("classroom").style.background);
    expect(mount("no-such-theme").style.background).toBe(mount("classroom").style.background);
    expect(mount("blackboard", theme).style.background).toBe(mount("classroom", theme).style.background);
  });
});
