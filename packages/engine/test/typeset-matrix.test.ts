import { describe, expect, it } from "vitest";
import { mathjaxTypesetter } from "../src/index";

/** 教学常见写法的排版与压平回归：扩展没注册、压平边界变了都会在这里挂。 */

/** 应当 100% 压平成 path 的写法。 */
const FLATTENED: ReadonlyArray<readonly [string, string]> = [
  ["上下标", "x^2 + a_{ij}"],
  ["分式 / dfrac", "\\frac{1}{2} + \\dfrac{a}{b}"],
  ["根号 / n 次根", "\\sqrt{x} + \\sqrt[3]{y}"],
  ["根式里套分式", "\\sqrt{\\frac{a}{b}}"],
  ["求和带上下限", "\\sum_{i=1}^{n} i^2"],
  ["积分", "\\int_0^1 f(x)\\,dx"],
  ["极限", "\\lim_{x \\to 0} \\frac{\\sin x}{x}"],
  ["矩阵", "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}"],
  ["方程组", "\\begin{cases} x+y=1 \\\\ x-y=3 \\end{cases}"],
  ["向量 / 上划线", "\\vec{v} + \\overline{AB}"],
  ["下括号", "\\underbrace{a+b}_{n}"],
  ["伸缩括号", "\\left( \\frac{a}{b} \\right)^2"],
  ["绝对值 / lvert", "|x| + \\lvert y \\rvert"],
  ["集合大括号", "\\left\\{ x \\mid x > 0 \\right\\}"],
  ["文本拉丁", "\\text{m/s} + v"],
  ["省略号", "1 + 2 + \\cdots + n"],
  ["点乘 / 度数", "\\vec{F} \\cdot \\hat{n} = 30^\\circ"],
  ["粗体矢量", "\\mathbf{F} = m\\boldsymbol{a}"],
  ["化学式", "\\ce{H2O + CO2}"],
  ["长箭头", "A \\xrightarrow{n} B"],
  ["单位", "50\\,\\mathrm{km/h}"],
  ["长推导", "v = v_0 + at = 0 + 9.8 \\times 2"],
];

/** 退回 image 的写法：带自身样式或真实文字，压平会丢信息。 */
const FALLBACKS: ReadonlyArray<readonly [string, string]> = [
  ["\\text{速度} = 3", "真实文字（<text> 字形）"],
  ["\\boxed{42}", "自带填充 / 描边的矩形"],
  ["\\cancel{x}", "<line> + 描边"],
  ["\\color{red}{y}", "内联色值（主题 token 之外的颜色）"],
];

const hasError = (terms: ReadonlyArray<{ assetRef?: string }>): boolean =>
  terms.some((term) => (term.assetRef ?? "").includes("data-mjx-error"));

describe("MathJax 语法覆盖：能压平的一律压平", () => {
  it.each(FLATTENED)("%s", (_name, latex) => {
    const result = mathjaxTypesetter.typeset(latex);
    expect(result.terms.length).toBeGreaterThan(0);
    expect(hasError(result.terms), `${latex} 出现了 MathJax 报错`).toBe(false);
    const missing = result.terms.filter((term) => term.d === undefined).map((term) => term.text);
    expect(missing, `${latex} 有 term 没压平：${missing.join(",")}`).toEqual([]);
    // 压平结果必须是有内容的路径（全空说明坐标算丢了）。
    expect(result.terms.some((term) => (term.d ?? "").length > 0)).toBe(true);
  });
});

describe("MathJax 语法覆盖：带样式 / 文字的如实退回 image", () => {
  it.each(FALLBACKS)("%s（%s）", (latex) => {
    const result = mathjaxTypesetter.typeset(latex);
    expect(hasError(result.terms)).toBe(false);
    // 至少一个 term 压平不了 → 组件发 image 叶子，渲染端用 SVG 兜底。
    expect(result.terms.some((term) => term.d === undefined)).toBe(true);
    expect(result.terms.some((term) => (term.assetRef ?? "").includes("<svg"))).toBe(true);
  });

  it("未定义命令只标红该命令", () => {
    const result = mathjaxTypesetter.typeset("x + \\unknowncommand{y}");
    expect(hasError(result.terms)).toBe(false);
  });
});

describe("MathJax 语法覆盖：TeX 扩展已注册", () => {
  it.each([
    ["\\dfrac", "\\dfrac{1}{2}"],
    ["pmatrix", "\\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}"],
    ["cases", "\\begin{cases} x=1 \\\\ y=2 \\end{cases}"],
    ["\\lvert", "\\lvert x \\rvert"],
    ["\\ce", "\\ce{H2O}"],
    ["\\boxed", "\\boxed{x}"],
    ["\\degree", "45\\degree"],
  ])("%s 不再触发 Undefined control sequence", (_name, latex) => {
    expect(hasError(mathjaxTypesetter.typeset(latex).terms)).toBe(false);
  });
});
