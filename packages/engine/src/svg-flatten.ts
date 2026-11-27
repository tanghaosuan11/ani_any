/** MathJax term SVG → 一条 px 坐标的 path；认不出的结构返回 undefined，由调用方退回 image。 */

type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m · n`（先 n 后 m，与 SVG 的 transform 列表语义一致）。 */
function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** 坐标保留 6 位小数：远低于 float32 在几百 px 量级的分辨率，也不会让数字串撑大 playable。 */
function format(n: number): string {
  const rounded = Math.round(n * 1e6) / 1e6;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function pt(m: Matrix, x: number, y: number): string {
  return `${format(m[0] * x + m[2] * y + m[4])} ${format(m[1] * x + m[3] * y + m[5])}`;
}

/* ---- 标签扫描 ---- */

interface Element {
  name: string;
  attrs: Record<string, string>;
  children: Element[];
}

/** 各标签允许出现的属性；出现清单外的属性就放弃压平（例如 fill-rule / opacity 会改变合成结果）。 */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  // 嵌套 <svg> 是 MathJax 画伸缩结构（上划线 / 下括号 / 长根号）的视口：x/y/width/height/viewBox。
  svg: ["xmlns", "viewBox", "width", "height", "x", "y", "style"],
  g: ["transform", "data-mml-node", "data-mjx-texclass", "data-term", "id", "class"],
  path: ["d", "transform", "data-c", "id", "class"],
  rect: ["x", "y", "width", "height", "transform", "id", "class"],
};

const ATTR = /([\w:-]+)\s*=\s*"([^"]*)"/g;

function parseAttrs(source: string): Record<string, string> | undefined {
  const attrs: Record<string, string> = {};
  let consumed = 0;
  for (const match of source.matchAll(ATTR)) {
    if (match.index !== consumed) {
      // 两个属性之间只允许空白；有裸属性 / 单引号 / 其它写法就放弃。
      if (source.slice(consumed, match.index).trim() !== "") return undefined;
    }
    attrs[match[1]!] = match[2]!;
    consumed = match.index! + match[0].length;
  }
  return source.slice(consumed).trim() === "" ? attrs : undefined;
}

/** 解析成元素树；出现文本节点（`<text>` 的内容）、注释、处理指令一律放弃。 */
function parseSvg(source: string): Element | undefined {
  const root: Element = { name: "#root", attrs: {}, children: [] };
  const stack: Element[] = [root];
  let i = 0;
  while (i < source.length) {
    const open = source.indexOf("<", i);
    if (open < 0) {
      if (source.slice(i).trim() !== "") return undefined;
      break;
    }
    if (source.slice(i, open).trim() !== "") return undefined;
    const close = source.indexOf(">", open);
    if (close < 0) return undefined;
    const body = source.slice(open + 1, close).trim();
    i = close + 1;
    if (body.startsWith("?") || body.startsWith("!")) return undefined;
    if (body.startsWith("/")) {
      const name = body.slice(1).trim();
      if (stack.length <= 1 || stack[stack.length - 1]!.name !== name) return undefined;
      stack.pop();
      continue;
    }
    const selfClosing = body.endsWith("/");
    const inner = selfClosing ? body.slice(0, -1) : body;
    const name = /^[A-Za-z][\w:-]*/.exec(inner)?.[0];
    if (!name) return undefined;
    const allowed = ALLOWED[name];
    if (!allowed) return undefined;
    const attrs = parseAttrs(inner.slice(name.length));
    if (!attrs) return undefined;
    for (const key of Object.keys(attrs)) {
      if (!allowed.includes(key) && !key.startsWith("data-")) return undefined;
    }
    const el: Element = { name, attrs, children: [] };
    stack[stack.length - 1]!.children.push(el);
    if (!selfClosing) stack.push(el);
  }
  if (stack.length !== 1) return undefined;
  const [svg] = root.children;
  if (root.children.length !== 1 || !svg || svg.name !== "svg") return undefined;
  return svg;
}

/* ---- transform ---- */

const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;
const NUM_EXACT = new RegExp(`^${NUM.source}$`);

function parseTransform(source: string): Matrix | undefined {
  let ctm = IDENTITY;
  let rest = source;
  while (rest.trim() !== "") {
    const match = /^(matrix|translate|scale|rotate)\s*\(([^)]*)\)\s*,?\s*/.exec(rest);
    if (!match) return undefined;
    const name = match[1]!;
    const args = match[2]!.split(/[\s,]+/).filter((s) => s !== "");
    if (!args.every((a) => NUM_EXACT.test(a))) return undefined;
    const n = args.map(Number);
    let next: Matrix;
    if (name === "matrix") {
      if (n.length !== 6) return undefined;
      next = [n[0]!, n[1]!, n[2]!, n[3]!, n[4]!, n[5]!];
    } else if (name === "translate") {
      if (n.length !== 1 && n.length !== 2) return undefined;
      next = [1, 0, 0, 1, n[0]!, n[1] ?? 0];
    } else if (name === "scale") {
      if (n.length !== 1 && n.length !== 2) return undefined;
      next = [n[0]!, 0, 0, n[1] ?? n[0]!, 0, 0];
    } else {
      // rotate(a [cx cy])
      if (n.length !== 1 && n.length !== 3) return undefined;
      const rad = (n[0]! * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const spin: Matrix = [cos, sin, -sin, cos, 0, 0];
      if (n.length === 3) {
        const [cx, cy] = [n[1]!, n[2]!];
        next = multiply(multiply([1, 0, 0, 1, cx, cy], spin), [1, 0, 0, 1, -cx, -cy]);
      } else {
        next = spin;
      }
    }
    ctm = multiply(ctm, next);
    rest = rest.slice(match[0].length);
  }
  return ctm;
}

/* ---- 路径数据 ---- */

type Seg = readonly string[];

const ARG_COUNT: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, Z: 0 };

/** 把路径的每个坐标点过一遍矩阵；H/V 变成 L（仿射变换后水平线不再水平）。 */
function transformPath(d: string, m: Matrix): string | undefined {
  if (d.trim() === "") return ""; // 空路径（如 MathJax 的不可见函数应用符 U+2061）不画东西，但不是压平失败。
  const tokens = d.match(new RegExp(`${NUM.source}|[A-Za-z]`, "g"));
  if (!tokens || tokens.length === 0) return undefined;
  const out: Seg[] = [];
  let cmd = "";
  let i = 0;

  const read = (): number | undefined => {
    const token = tokens[i];
    if (token === undefined || /[A-Za-z]/.test(token)) return undefined;
    i++;
    const value = Number(token);
    return Number.isFinite(value) ? value : undefined;
  };

  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;

  while (i < tokens.length) {
    const token = tokens[i]!;
    if (/[A-Za-z]/.test(token)) {
      cmd = token;
      i++;
    }
    const upper = cmd.toUpperCase();
    const count = ARG_COUNT[upper];
    if (count === undefined) return undefined; // 弧线 A/a 等不认识的命令
    if (upper === "Z") {
      // Z 不接受参数：后面若直接跟数字，说明路径语法不认识，放弃。
      if (i < tokens.length && !/[A-Za-z]/.test(tokens[i]!)) return undefined;
      out.push(["Z"]);
      cx = startX;
      cy = startY;
      continue;
    }
    const rel = cmd !== upper;
    const args: number[] = [];
    for (let k = 0; k < count; k++) {
      const value = read();
      if (value === undefined) return undefined;
      args.push(value);
    }
    const ax = (v: number): number => (rel ? cx + v : v);
    const ay = (v: number): number => (rel ? cy + v : v);

    if (upper === "M" || upper === "L") {
      const x = ax(args[0]!);
      const y = ay(args[1]!);
      out.push([upper, pt(m, x, y)]);
      if (upper === "M") {
        startX = x;
        startY = y;
        // M 后面多出来的坐标对按 L 处理（SVG 规则）。
        cmd = rel ? "l" : "L";
      }
      cx = x;
      cy = y;
    } else if (upper === "H") {
      const x = ax(args[0]!);
      out.push(["L", pt(m, x, cy)]);
      cx = x;
    } else if (upper === "V") {
      const y = ay(args[0]!);
      out.push(["L", pt(m, cx, y)]);
      cy = y;
    } else if (upper === "C" || upper === "S" || upper === "Q" || upper === "T") {
      const points: string[] = [];
      for (let k = 0; k < count; k += 2) points.push(pt(m, ax(args[k]!), ay(args[k + 1]!)));
      out.push([upper, points.join(" ")]);
      cx = ax(args[count - 2]!);
      cy = ay(args[count - 1]!);
    } else {
      return undefined;
    }
  }
  return out.map(([name, coords]) => (coords === undefined || coords === "" ? name : `${name}${coords}`)).join("");
}

/** `rect` → 闭合路径（只支持直角矩形；带 rx/ry 的直接放弃）。 */
function rectToPath(el: Element, m: Matrix): string | undefined {
  if (el.attrs.rx !== undefined || el.attrs.ry !== undefined) return undefined;
  const num = (key: string): number => {
    const raw = el.attrs[key];
    if (raw === undefined) return 0;
    const value = Number(raw);
    return Number.isFinite(value) ? value : NaN;
  };
  const x = num("x");
  const y = num("y");
  const w = num("width");
  const h = num("height");
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return undefined;
  return `M${pt(m, x, y)}L${pt(m, x + w, y)}L${pt(m, x + w, y + h)}L${pt(m, x, y + h)}Z`;
}

/* ---- 入口 ---- */

/**
 * `<svg>` 视口 → 父坐标系的映射：先按 viewBox 缩放，再平移到 (x, y)。
 * 宽高比不一致或尺寸非法时放弃；零尺寸表示「不渲染」（SVG 规范），不是失败。
 */
function viewportMatrix(svg: Element): Matrix | "empty" | undefined {
  const viewBox = svg.attrs.viewBox;
  const width = Number(svg.attrs.width);
  const height = Number(svg.attrs.height);
  const x = svg.attrs.x === undefined ? 0 : Number(svg.attrs.x);
  const y = svg.attrs.y === undefined ? 0 : Number(svg.attrs.y);
  if (!viewBox || ![width, height, x, y].every(Number.isFinite) || width < 0 || height < 0) return undefined;
  const box = viewBox.split(/[\s,]+/).filter(Boolean).map(Number);
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n))) return undefined;
  const [vbX, vbY, vbW, vbH] = box as [number, number, number, number];
  if (width === 0 || height === 0 || vbW === 0 || vbH === 0) return "empty";
  if (vbW < 0 || vbH < 0) return undefined;
  const sx = width / vbW;
  const sy = height / vbH;
  if (Math.abs(sx - sy) > 1e-6 * Math.max(sx, sy)) return undefined;
  return [sx, 0, 0, sy, x - vbX * sx, y - vbY * sy];
}

function walk(el: Element, ctm: Matrix, out: string[]): boolean {
  if (el.name === "svg") {
    // 根 svg 与嵌套 svg 走同一套视口换算（嵌套 svg 是伸缩结构的分段视口）。
    const viewport = viewportMatrix(el);
    if (viewport === undefined) return false;
    if (viewport === "empty") return true;
    const inner = multiply(ctm, viewport);
    for (const child of el.children) if (!walk(child, inner, out)) return false;
    return true;
  }

  const local = el.attrs.transform !== undefined ? parseTransform(el.attrs.transform) : IDENTITY;
  if (!local) return false;
  const m = multiply(ctm, local);

  if (el.name === "path") {
    const d = el.attrs.d;
    if (d === undefined) return false;
    const flat = transformPath(d, m);
    if (flat === undefined) return false;
    if (flat !== "") out.push(flat);
    return true;
  }
  if (el.name === "rect") {
    const flat = rectToPath(el, m);
    if (!flat) return false;
    out.push(flat);
    return true;
  }
  for (const child of el.children) if (!walk(child, m, out)) return false;
  return true;
}

/** 压平结果：一条 px 坐标的 path（原点 = 最外层 SVG 左上角）；空串表示这个 term 不画东西（不是失败）。 */
export function flattenSvgToPath(source: string): string | undefined {
  const svg = parseSvg(source);
  if (!svg) return undefined;
  const out: string[] = [];
  if (!walk(svg, IDENTITY, out)) return undefined;
  return out.join("");
}
