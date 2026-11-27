import { MATH_EM } from "@aniany/core";
import type { TermBox, TypesetResult } from "@aniany/contracts";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
// mathjax-full 的扩展必须 import 才会注册到 TeX input；只写 `packages` 选项不生效，
// 缺包时 \dfrac / 矩阵 / 方程组会让整条公式变成红色报错文本。
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js";
import "mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js";
import "mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "mathjax-full/js/input/tex/cancel/CancelConfiguration.js";
import "mathjax-full/js/input/tex/color/ColorConfiguration.js";
import "mathjax-full/js/input/tex/enclose/EncloseConfiguration.js";
import "mathjax-full/js/input/tex/extpfeil/ExtpfeilConfiguration.js";
import "mathjax-full/js/input/tex/gensymb/GensymbConfiguration.js";
import "mathjax-full/js/input/tex/mhchem/MhchemConfiguration.js";
import "mathjax-full/js/input/tex/textcomp/TextcompConfiguration.js";
import "mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js";
import "mathjax-full/js/input/tex/upgreek/UpgreekConfiguration.js";
import "mathjax-full/js/input/tex/verb/VerbConfiguration.js";
import { flattenSvgToPath } from "./svg-flatten";

/**
 * 公式排版能力（compile 的 asset 阶段注入）。
 *
 * mathjax 实现：整体 MathJax 排版（保留 baseline/kerning），并给每个 term 的顶层 <g>
 * 包一层 `data-term="tN"`，这样 renderer 可以在整图 SVG 内直接按 term 控制 opacity（逐项出现），
 * 无需坐标换算、不丢排版质量。terms 的 bbox 用整图 SVG 坐标（供 morph/高亮）。
 */
export interface Typesetter {
  id: string;
  typeset(latex: string): TypesetResult;
}

export const placeholderTypesetter: Typesetter = {
  id: "typeset.placeholder/1",
  typeset(latex) {
    const terms = parseTerms(latex);
    const relation = terms.find((t) => t.text === "=");
    return { assetRef: `formula:${latex}`, terms, ...(relation ? { alignX: relation.bbox.x } : {}) };
  },
};

/* ---- MathJax-full 真排版 + term 可寻址 ---- */

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
/**
 * 扩展名单按学科取用；不含 braket：它把 `|` 重定义成量子括号，与绝对值语义冲突。
 * noundefined 让未定义命令就地标红，不吞整条公式。
 */
const TEX_PACKAGES = [
  "base",
  "ams",
  "newcommand",
  "noundefined",
  "boldsymbol",
  "cancel",
  "color",
  "enclose",
  "extpfeil",
  "gensymb",
  "mhchem",
  "textcomp",
  "textmacros",
  "upgreek",
  "verb",
];
const tex = new TeX({ packages: TEX_PACKAGES });
const svg = new SVG({ fontCache: "none" });
const doc = mathjax.document("", { InputJax: tex, OutputJax: svg });

const get = (n: unknown, a: string): string | undefined => adaptor.getAttribute(n as never, a) ?? undefined;
const kids = (n: unknown): unknown[] => adaptor.childNodes(n as never) as unknown[];
const parseX = (tr: string | undefined): number => {
  const m = tr?.match(/translate\(\s*([-\d.]+)/);
  return m ? Number(m[1]) : 0;
};
/** +/-/± 视为「带符号项的开头」；其余 operator（=、比较符等）视为独立项。 */
const isSign = (dataC: string | undefined): boolean => ["2B", "2212", "2D", "B1"].includes(dataC ?? "");
/** 关系符：= < > ≤ ≥ ≠ ≈（推导优先按第一个等号对齐，没有等号时按第一个关系符）。 */
const isRelation = (dataC: string | undefined): boolean => ["3D", "3C", "3E", "2264", "2265", "2260", "2248"].includes(dataC ?? "");

/** 统一缩放（viewBox unit → px）：所有公式共用同一缩放，term 的绝对位置可跨公式直接比较 / 插值。
 *  MathJax 1em = 1000 viewBox 单位，按 MATH_EM 换算成基准画布像素。 */
const SCALE = MATH_EM / 1000;

interface GlyphInfo {
  el: unknown;
  x: number;
  nextX: number;
  kind: string | undefined;
  dataC: string | undefined;
}

/**
 * `\boxed` 的框、`\cancel` 的斜线只有 `stroke-width` 没有 `stroke`，而 SVG 默认 stroke 是 none：
 * 不补颜色就画不出来。补成 currentColor，由渲染端解析（Web 走 CSS color，Skia 换成主题色）。
 */
const GRAPHIC = /<(path|rect|line|polygon|polyline|text)\b([^>]*)>/g;

function withStrokeColor(svg: string): string {
  return svg.replace(GRAPHIC, (match, tag: string, attrs: string) => {
    if (!/\sstroke-width="/.test(attrs) || /\sstroke="/.test(attrs)) return match;
    return `<${tag} stroke="currentColor"${attrs}>`;
  });
}

/** 整体排版 + 重建带 data-term 的 SVG + terms（SVG 坐标）。 */
function typesetWithTermIds(latex: string): TypesetResult {
  const container = doc.convert(latex, { display: true }) as unknown;
  const svgEl = kids(container)[0];
  const viewBox = svgEl ? get(svgEl, "viewBox") : undefined;
  const scaleG = svgEl ? kids(svgEl)[0] : undefined;
  const scaleTr = scaleG ? get(scaleG, "transform") : undefined;
  const mathG = scaleG ? kids(scaleG)[0] : undefined;
  const glyphEls = mathG ? kids(mathG) : [];

  if (!viewBox || !scaleTr || glyphEls.length === 0) {
    return { assetRef: adaptor.innerHTML(container as never), terms: parseTerms(latex) };
  }

  const vb = viewBox.split(/\s+/).map(Number);
  const vbY = vb[1] ?? 0;
  const vw = vb[2] ?? 0;
  const vh = vb[3] ?? 0;

  const infos: GlyphInfo[] = glyphEls.map((g, i) => {
    const x = parseX(get(g, "transform"));
    const nextX = i + 1 < glyphEls.length ? parseX(get(glyphEls[i + 1]!, "transform")) : vw;
    const path = kids(g)[0];
    return { el: g, x, nextX, kind: get(g, "data-mml-node"), dataC: path ? get(path, "data-c") : undefined };
  });

  // 分组：mn/mi 连续合并；mo 是 +/- 符号则与后面的 mn/mi 合并，否则独立项。
  const groups: GlyphInfo[][] = [];
  let cur: GlyphInfo[] = [];
  const flush = () => {
    if (cur.length) {
      groups.push(cur);
      cur = [];
    }
  };
  for (const info of infos) {
    if (info.kind === "mo") {
      if (isSign(info.dataC)) {
        flush();
        cur = [info];
      } else {
        flush();
        groups.push([info]);
      }
    } else {
      cur.push(info);
    }
  }
  flush();

  // 保留原 SVG 的 vertical-align（基线对齐）；尺寸统一用固定 px 缩放（不用 ex 自适应）。
  const style = get(svgEl!, "style");
  const styleAttr = style ? ` style="${style}"` : "";
  const sizeAttrs = `width="${vw * SCALE}" height="${vh * SCALE}"${styleAttr}`;

  // 重建 SVG：整体 viewBox/transform 保留，每个 term 的顶层 glyph <g> 包一层 data-term。
  // 必须用 outerHTML（保留 glyph 的 <g transform=translate(x,0)>），否则 transform 丢失导致全部叠在 x=0。
  const termMarkup = groups
    .map((grp, i) => `<g data-term="t${i}">${grp.map((g) => adaptor.outerHTML(g.el as never)).join("")}</g>`)
    .join("");
  const rebuilt = withStrokeColor(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" ${sizeAttrs}><g transform="${scaleTr}"><g data-mml-node="math">${termMarkup}</g></g></svg>`);

  const textTerms = parseTerms(latex);
  const terms: TermBox[] = groups.map((grp, i) => {
    const startX = grp[0]!.x;
    const endX = grp[grp.length - 1]!.nextX;
    const termW = endX - startX;
    const glyphHtml = grp.map((g) => adaptor.outerHTML(g.el as never)).join("");
    // tight term SVG：viewBox 只截取该 term 的横向区域（纵向保留全高，维持 baseline 对齐），
    // 显示尺寸按统一缩放。bbox 用 px、x 相对公式左边，供 layout 定位与跨公式 morph 插值。
    const termSvg = withStrokeColor(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${startX} ${vbY} ${termW} ${vh}" width="${termW * SCALE}" height="${vh * SCALE}"${styleAttr}><g transform="${scaleTr}"><g data-mml-node="math">${glyphHtml}</g></g></svg>`);
    // 认不出的结构（<text> / 弧线 / 自带样式）压平不了，只给 assetRef 让组件退回 image。
    const d = flattenSvgToPath(termSvg);
    return {
      id: `t${i}`,
      text: textTerms[i]?.text ?? grp.map((g) => g.dataC ?? "").join(""),
      bbox: { x: startX * SCALE, y: 0, width: termW * SCALE, height: vh * SCALE },
      assetRef: termSvg,
      ...(d !== undefined ? { d } : {}),
    };
  });

  // 对齐锚点：优先第一个等号（推导按等号对齐成列）；没有等号时取第一个关系符（< > ≤ …）。
  const isMo = (grp: GlyphInfo[]) => grp.length === 1 && grp[0]!.kind === "mo";
  const relation = groups.find((grp) => isMo(grp) && grp[0]!.dataC === "3D") ?? groups.find((grp) => isMo(grp) && isRelation(grp[0]!.dataC));
  return {
    assetRef: rebuilt,
    terms,
    size: { width: vw * SCALE, height: vh * SCALE },
    ...(relation ? { alignX: relation[0]!.x * SCALE } : {}),
  };
}

const typesetCache = new Map<string, TypesetResult>();

export const mathjaxTypesetter: Typesetter = {
  id: "typeset.mathjax/3.2",
  typeset(latex) {
    const hit = typesetCache.get(latex);
    if (hit) return hit;
    let result: TypesetResult;
    try {
      result = typesetWithTermIds(latex);
    } catch {
      result = { assetRef: `formula:${latex}`, terms: parseTerms(latex) };
    }
    typesetCache.set(latex, result);
    return result;
  },
};

/** 占位：按 `=` 分左右，再按 `+ -` 切分（符号合并到后一个 term），给递增 x 的占位 bbox。 */
export function parseTerms(latex: string): TermBox[] {
  const terms: TermBox[] = [];
  let x = 0;
  const [lhs = "", rhs = ""] = latex.split("=");
  const parts = [
    ...lhs.split(/(?=[+-])/).map((s) => s.replace(/\s+/g, "")).filter((s) => s.length > 0),
    "=",
    ...rhs.split(/(?=[+-])/).map((s) => s.replace(/\s+/g, "")).filter((s) => s.length > 0),
  ];
  for (const text of parts) {
    const width = Math.max(text.length * 12, 8);
    terms.push({ id: `t${terms.length}`, text, bbox: { x, y: 0, width, height: 24 } });
    x += width + 4;
  }
  return terms;
}
