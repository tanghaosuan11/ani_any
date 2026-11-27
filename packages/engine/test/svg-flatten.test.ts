import { describe, expect, it } from "vitest";
import { flattenSvgToPath } from "../src/index";

/** 构造一个最小 SVG：默认 1:1 视口，方便直接断言坐标。 */
function svg(inner: string, attrs = 'viewBox="0 0 100 100" width="100" height="100"'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;
}

describe("公式 SVG 压平", () => {
  it("viewBox 1:1 时坐标原样搬", () => {
    expect(flattenSvgToPath(svg(`<g transform="scale(1,-1)"><g data-mml-node="math"><path d="M0 0L10 5Z"/></g></g>`))).toBe("M0 0L10 -5Z");
  });

  it("viewBox 与父级 transform 复合", () => {
    // 20/10 = 2 倍缩放；先 translate(1,2) 再按视口放大：点 (1,1) → (2,3) → (4,6)。
    expect(flattenSvgToPath(svg(`<g transform="translate(1,2)"><path d="M1 1L2 2"/></g>`, 'viewBox="0 0 10 10" width="20" height="20"'))).toBe("M4 6L6 8");
  });

  it("path 自带 transform 也参与复合", () => {
    expect(flattenSvgToPath(svg(`<path d="M0 0L1 0" transform="translate(5,0)"/>`))).toBe("M5 0L6 0");
  });

  it("带缩放的 path transform", () => {
    expect(flattenSvgToPath(svg(`<path d="M0 0L10 0" transform="translate(5,5) scale(0.5)"/>`, 'viewBox="0 0 100 100" width="100" height="100"'))).toBe(
      "M5 5L10 5"
    );
  });

  it("rect（分数线）转成闭合路径", () => {
    expect(flattenSvgToPath(svg(`<rect x="1" y="2" width="3" height="4"/>`))).toBe("M1 2L4 2L4 6L1 6Z");
  });

  it("H / V 变 L（仿射变换后水平线不再水平）", () => {
    expect(flattenSvgToPath(svg(`<path d="M1 1H5V7Z"/>`))).toBe("M1 1L5 1L5 7Z");
  });

  it("相对命令与隐式重复（m 后多组坐标按 l 处理）", () => {
    expect(flattenSvgToPath(svg(`<path d="m1 1l2 0z"/>`))).toBe("M1 1L3 1Z");
    expect(flattenSvgToPath(svg(`<path d="M0 0 1 1 2 2"/>`))).toBe("M0 0L1 1L2 2");
  });

  it("Q / T 只变端点，光滑命令保持", () => {
    expect(flattenSvgToPath(svg(`<path d="M0 0Q5 5 10 0T20 0"/>`))).toBe("M0 0Q5 5 10 0T20 0");
  });

  it("空路径 = 不画东西，但不是失败", () => {
    expect(flattenSvgToPath(svg(`<g><path d=""/></g>`))).toBe("");
  });

  it("零尺寸 term 输出空串", () => {
    expect(flattenSvgToPath(svg(`<g><path d="M0 0L1 1"/></g>`, 'viewBox="0 0 0 10" width="0" height="10"'))).toBe("");
  });

  it("字形压不平的退回 image", () => {
    expect(flattenSvgToPath(svg(`<g><text data-variant="normal" transform="scale(1,-1)">停</text></g>`))).toBeUndefined();
  });

  it("弧线命令压平不了 → undefined", () => {
    expect(flattenSvgToPath(svg(`<path d="M0 0A5 5 0 1 0 10 0Z"/>`))).toBeUndefined();
  });

  it("fill-rule 等属性出现时放弃", () => {
    expect(flattenSvgToPath(svg(`<path d="M0 0L1 1Z" fill-rule="evenodd"/>`))).toBeUndefined();
  });

  it("宽高比与 viewBox 不一致时放弃", () => {
    expect(flattenSvgToPath(svg(`<path d="M0 0L1 1"/>`, 'viewBox="0 0 10 10" width="20" height="10"'))).toBeUndefined();
  });

  it("未知标签或结构不完整时放弃", () => {
    expect(flattenSvgToPath(svg(`<g><use href="#x"/></g>`))).toBeUndefined();
    expect(flattenSvgToPath(`<svg viewBox="0 0 10 10" width="10" height="10"><g>`)).toBeUndefined();
    expect(flattenSvgToPath("not a svg")).toBeUndefined();
  });
});

describe("嵌套 <svg>（伸缩结构：上划线 / 下括号 / 长根号）", () => {
  it("嵌套视口复合后乘父级 CTM", () => {
    // 外层 1:1，内层 viewBox 从 377.2 起、平移到 (10, 20)：路径坐标先减 377.2 再加 10。
    const inner = `<svg x="10" y="20" width="100" height="50" viewBox="377.2 0 100 50"><path d="M377.2 0L477.2 50"/></svg>`;
    expect(flattenSvgToPath(svg(inner))).toBe("M10 20L110 70");
  });

  it("嵌套视口是等比缩放：宽高比不一致时放弃", () => {
    const inner = `<svg x="0" y="0" width="200" height="50" viewBox="0 0 100 50"><path d="M0 0L1 1"/></svg>`;
    expect(flattenSvgToPath(svg(inner))).toBeUndefined();
  });

  it("零尺寸的嵌套视口 = 不渲染，但不算失败", () => {
    const inner = `<svg x="0" y="0" width="0" height="10" viewBox="0 0 10 10"><path d="M0 0L1 1"/></svg>`;
    expect(flattenSvgToPath(svg(inner))).toBe("");
  });
});
