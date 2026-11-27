import type { PlotCurve } from "@aniany/contracts";

/** 把编辑框里的函数 / 方程采样成 plot 的 points 曲线；不引入新合同。 */

type EvalNode = (x: number, y: number) => number;
type Point = { x: number; y: number };

const FUNCTIONS: Record<string, (value: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  log2: Math.log2,
  log10: Math.log10,
};

const SAMPLE_COUNT = 480;
const GRID_SIZE = 100;

interface Token {
  kind: "number" | "ident" | "op";
  value: string;
  number?: number;
}

class ExpressionError extends Error {}

function normalize(input: string): string {
  let text = input
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/π/g, "pi")
    .replace(/√\s*\(/g, "sqrt(")
    .replace(/√/g, "sqrt");
  while (/\|[^|]+\|/.test(text)) text = text.replace(/\|([^|]+)\|/g, "abs($1)");
  return text;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    const space = /^\s+/.exec(rest);
    if (space) {
      index += space[0].length;
      continue;
    }
    const number = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(rest);
    if (number) {
      tokens.push({ kind: "number", value: number[0], number: Number(number[0]) });
      index += number[0].length;
      continue;
    }
    const ident = /^[A-Za-z]+[0-9]*/.exec(rest);
    if (ident) {
      tokens.push({ kind: "ident", value: ident[0].toLowerCase() });
      index += ident[0].length;
      continue;
    }
    const op = /^[+\-*/^(),]/.exec(rest);
    if (op) {
      tokens.push({ kind: "op", value: op[0] });
      index += op[0].length;
      continue;
    }
    throw new ExpressionError(`不认识的字符：${rest[0]}`);
  }

  const withMultiply: Token[] = [];
  for (const token of tokens) {
    const previous = withMultiply[withMultiply.length - 1];
    if (previous) {
      const previousEnds = previous.kind === "number" || previous.kind === "ident" || (previous.kind === "op" && previous.value === ")");
      const tokenStarts = token.kind === "number" || token.kind === "ident" || (token.kind === "op" && token.value === "(");
      const functionCall = previous.kind === "ident" && FUNCTIONS[previous.value] !== undefined;
      if (previousEnds && tokenStarts && !functionCall) withMultiply.push({ kind: "op", value: "*" });
    }
    withMultiply.push(token);
  }
  return withMultiply;
}

function hasVariable(source: string, name: "x" | "y"): boolean {
  try {
    return tokenize(source).some((token) => token.kind === "ident" && token.value === name);
  } catch {
    return false;
  }
}

class Parser {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): EvalNode {
    const node = this.expression();
    if (this.peek()) throw new ExpressionError("表达式没有结束");
    return node;
  }

  private peek(): Token | undefined {
    return this.tokens[this.index];
  }

  private take(): Token | undefined {
    return this.tokens[this.index++];
  }

  private isOp(value: string): boolean {
    return this.peek()?.kind === "op" && this.peek()?.value === value;
  }

  private expression(): EvalNode {
    let left = this.term();
    while (this.isOp("+") || this.isOp("-")) {
      const op = this.take()!.value;
      const right = this.term();
      const a = left;
      left = op === "+" ? (x, y) => a(x, y) + right(x, y) : (x, y) => a(x, y) - right(x, y);
    }
    return left;
  }

  private term(): EvalNode {
    let left = this.unary();
    while (this.isOp("*") || this.isOp("/")) {
      const op = this.take()!.value;
      const right = this.unary();
      const a = left;
      left = op === "*" ? (x, y) => a(x, y) * right(x, y) : (x, y) => a(x, y) / right(x, y);
    }
    return left;
  }

  private unary(): EvalNode {
    if (this.isOp("+")) {
      this.take();
      return this.unary();
    }
    if (this.isOp("-")) {
      this.take();
      const node = this.unary();
      return (x, y) => -node(x, y);
    }
    return this.power();
  }

  private power(): EvalNode {
    const base = this.primary();
    if (!this.isOp("^")) return base;
    this.take();
    const exponent = this.unary();
    return (x, y) => base(x, y) ** exponent(x, y);
  }

  private primary(): EvalNode {
    const token = this.take();
    if (!token) throw new ExpressionError("表达式不完整");
    if (token.kind === "number") {
      const value = token.number!;
      return () => value;
    }
    if (token.kind === "op" && token.value === "(") {
      const node = this.expression();
      if (!this.isOp(")")) throw new ExpressionError("缺少右括号");
      this.take();
      return node;
    }
    if (token.kind !== "ident") throw new ExpressionError(`不认识的记号：${token.value}`);

    if (token.value === "x") return (x) => x;
    if (token.value === "y") return (_x, y) => y;
    if (token.value === "pi") return () => Math.PI;
    if (token.value === "e") return () => Math.E;

    const fn = FUNCTIONS[token.value];
    if (!fn) throw new ExpressionError(`不支持的函数：${token.value}`);
    const argument = this.isOp("(")
      ? (() => {
          this.take();
          const node = this.expression();
          if (!this.isOp(")")) throw new ExpressionError(`函数 ${token.value} 缺少右括号`);
          this.take();
          return node;
        })()
      : this.unary();
    return (x, y) => fn(argument(x, y));
  }
}

function compile(input: string): EvalNode {
  return new Parser(tokenize(input)).parse();
}

function formatCoefficients(coefficients: readonly number[]): string {
  const terms: string[] = [];
  for (let power = coefficients.length - 1; power >= 0; power--) {
    const coefficient = coefficients[power] ?? 0;
    if (Math.abs(coefficient) < 1e-12) continue;
    const negative = coefficient < 0;
    const absolute = Math.abs(coefficient);
    const body =
      power === 0
        ? `${absolute}`
        : `${absolute === 1 ? "" : `${absolute}`}x${power === 1 ? "" : `^${power}`}`;
    if (terms.length === 0) terms.push(`${negative ? "-" : ""}${body}`);
    else terms.push(`${negative ? "-" : "+"} ${body}`);
  }
  return terms.length > 0 ? terms.join(" ") : "0";
}

/** 已知曲线 → 编辑框里的表达式；points 曲线用首次生成时写回的 label。 */
export function curveExpression(curves: readonly PlotCurve[] | undefined): string | undefined {
  const curve = curves?.[0];
  if (!curve) return undefined;
  if (curve.kind === "polynomial") return formatCoefficients(curve.coefficients);
  if (curve.kind === "rational") return `(${formatCoefficients(curve.numerator)}) / (${formatCoefficients(curve.denominator)})`;
  if (curve.kind === "trig") {
    const amplitude = curve.amplitude ?? 1;
    const frequency = curve.frequency ?? 1;
    const phase = curve.phase ?? 0;
    const offset = curve.offset ?? 0;
    const argument = `${frequency === 1 ? "" : `${frequency}`}x${phase === 0 ? "" : phase > 0 ? ` + ${phase}` : ` - ${Math.abs(phase)}`}`;
    const head = `${amplitude === 1 ? "" : `${amplitude}`}${curve.fn}(${argument})`;
    return `${head}${offset === 0 ? "" : offset > 0 ? ` + ${offset}` : ` - ${Math.abs(offset)}`}`;
  }
  if (curve.kind === "log") {
    const base = curve.base ?? 10;
    const argument = base === 10 ? "log(x)" : base === 2 ? "log2(x)" : base === Math.E ? "ln(x)" : `log(x) / log(${base})`;
    const coefficient = curve.coefficient ?? 1;
    const head = coefficient === 1 ? argument : `${coefficient} * ${argument}`;
    const offset = curve.offset ?? 0;
    return `${head}${offset === 0 ? "" : offset > 0 ? ` + ${offset}` : ` - ${Math.abs(offset)}`}`;
  }
  return curve.kind === "points" ? curve.label : undefined;
}

export interface PlotFunctionResult {
  curves: PlotCurve[];
  expression: string;
  title: string;
  /** 隐式方程（x 与 y 都有）要用等比坐标轴，否则圆会被拉成椭圆。 */
  aspect?: "equal";
  /** x = f(y) 以 y 轴为准（推导 x），其余以 x 为准。 */
  aspectAxis?: "y";
}

export type PlotFunctionParse = { ok: true; result: PlotFunctionResult } | { ok: false; error: string };

function flushSegment(segments: Point[][], current: Point[]): Point[] {
  if (current.length > 1) segments.push(current);
  return [];
}

function sampleCurve(pointAt: (parameter: number) => Point, min: number, max: number): Point[][] {
  const segments: Point[][] = [];
  let current: Point[] = [];
  let previous: Point | undefined;
  for (let index = 0; index <= SAMPLE_COUNT; index++) {
    const parameter = min + ((max - min) * index) / SAMPLE_COUNT;
    const point = pointAt(parameter);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      current = flushSegment(segments, current);
      previous = undefined;
      continue;
    }
    if (previous) {
      const middle = pointAt(parameter - (max - min) / SAMPLE_COUNT / 2);
      const pole =
        !Number.isFinite(middle.x) ||
        !Number.isFinite(middle.y) ||
        (Math.abs(middle.y) > 50 && Math.abs(middle.y) > Math.max(Math.abs(previous.y), Math.abs(point.y)) * 4) ||
        (Math.abs(middle.x) > 50 && Math.abs(middle.x) > Math.max(Math.abs(previous.x), Math.abs(point.x)) * 4);
      if (pole) current = flushSegment(segments, current);
    }
    current.push(point);
    previous = point;
  }
  flushSegment(segments, current);
  return segments;
}

function explicitCurves(source: string, min: number, max: number, title: string, axis: "x" | "y"): PlotCurve[] | { error: string } {
  let node: EvalNode;
  try {
    node = compile(source);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  const pointAt =
    axis === "x" ? (x: number) => ({ x, y: node(x, 0) }) : (y: number) => ({ x: node(0, y), y });
  const segments = sampleCurve(pointAt, min, max);
  if (segments.length === 0) return { error: "这个函数在给定区间内没有可绘制的点" };
  return segments.map((points, index) => ({
    kind: "points",
    points,
    ...(index === 0 ? { label: title } : {}),
  }));
}

function interpolate(a: Point, b: Point, valueA: number, valueB: number): Point {
  const denominator = valueA - valueB;
  const t = Math.abs(denominator) < 1e-12 ? 0.5 : valueA / denominator;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function sameSign(a: number, b: number): boolean {
  return (a < 0 && b < 0) || (a > 0 && b > 0) || (a === 0 && b === 0);
}

function cellSegments(corners: Array<{ point: Point; value: number }>): Array<[Point, Point]> {
  const crossings: Point[] = [];
  for (let index = 0; index < 4; index++) {
    const a = corners[index]!;
    const b = corners[(index + 1) % 4]!;
    if (!Number.isFinite(a.value) || !Number.isFinite(b.value) || sameSign(a.value, b.value)) continue;
    crossings.push(interpolate(a.point, b.point, a.value, b.value));
  }
  if (crossings.length === 2) return [[crossings[0]!, crossings[1]!]];
  if (crossings.length === 4) {
    return [
      [crossings[0]!, crossings[1]!],
      [crossings[2]!, crossings[3]!],
    ];
  }
  return [];
}

function pointKey(point: Point): string {
  return `${point.x.toFixed(4)},${point.y.toFixed(4)}`;
}

/** 把网格里的零散线段接成多段折线，圆 / 椭圆这类闭合曲线才能连续画出来。 */
function chainSegments(segments: Array<[Point, Point]>): Point[][] {
  const adjacency = new Map<string, Array<{ id: number; point: Point }>>();
  segments.forEach(([a, b], id) => {
    const add = (from: Point, to: Point) => {
      const list = adjacency.get(pointKey(from)) ?? [];
      list.push({ id, point: to });
      adjacency.set(pointKey(from), list);
    };
    add(a, b);
    add(b, a);
  });

  const used = new Set<number>();
  const walk = (start: Point, fromId: number): Point[] => {
    const points = [start];
    let current = start;
    let previousId = fromId;
    while (true) {
      const next = (adjacency.get(pointKey(current)) ?? []).find((item) => !used.has(item.id) && item.id !== previousId);
      if (!next) break;
      used.add(next.id);
      points.push(next.point);
      current = next.point;
      previousId = next.id;
    }
    return points;
  };

  const polylines: Point[][] = [];
  for (let id = 0; id < segments.length; id++) {
    if (used.has(id)) continue;
    const [a, b] = segments[id]!;
    used.add(id);
    const forward = walk(b, id);
    const backward = walk(a, id);
    const points = [...backward.slice(1).reverse(), a, ...forward.slice(1)];
    if (points.length > 1) polylines.push(points);
  }
  return polylines;
}

function implicitCurves(
  source: string,
  ranges: { xMin?: number; xMax?: number; yMin?: number; yMax?: number },
  title: string
): PlotCurve[] | { error: string } {
  let node: EvalNode;
  try {
    node = compile(source);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  const xMin = ranges.xMin ?? -5;
  const xMax = ranges.xMax ?? 5;
  const yMin = ranges.yMin ?? -5;
  const yMax = ranges.yMax ?? 5;
  if (!(xMin < xMax) || !(yMin < yMax)) return { error: "坐标范围不合法" };

  const segments: Array<[Point, Point]> = [];
  for (let row = 0; row < GRID_SIZE; row++) {
    const y0 = yMin + ((yMax - yMin) * row) / GRID_SIZE;
    const y1 = yMin + ((yMax - yMin) * (row + 1)) / GRID_SIZE;
    for (let column = 0; column < GRID_SIZE; column++) {
      const x0 = xMin + ((xMax - xMin) * column) / GRID_SIZE;
      const x1 = xMin + ((xMax - xMin) * (column + 1)) / GRID_SIZE;
      const value = (x: number, y: number) => {
        const raw = node(x, y);
        return Math.abs(raw) < 1e-9 ? 1e-9 : raw;
      };
      const corners = [
        { point: { x: x0, y: y0 }, value: value(x0, y0) },
        { point: { x: x1, y: y0 }, value: value(x1, y0) },
        { point: { x: x1, y: y1 }, value: value(x1, y1) },
        { point: { x: x0, y: y1 }, value: value(x0, y1) },
      ];
      segments.push(...cellSegments(corners));
    }
  }
  if (segments.length === 0) return { error: "这个方程在给定范围内没有可绘制的点" };
  const polylines = chainSegments(segments);
  if (polylines.length === 0) return { error: "这个方程在给定范围内没有可绘制的点" };
  return polylines.map((points, index) => ({
    kind: "points",
    points,
    ...(index === 0 ? { label: title } : {}),
  }));
}

export function parsePlotFunction(
  input: string,
  range: { xMin?: number; xMax?: number; yMin?: number; yMax?: number } = {}
): PlotFunctionParse {
  const text = normalize(input);
  if (!text) return { ok: false, error: "请填写函数表达式" };

  const parts = text.split("=");
  if (parts.length > 2) return { ok: false, error: "只能有一个等号" };
  if (parts.length === 1) {
    if (hasVariable(text, "y")) {
      const title = `${text} = 0`;
      const curves = implicitCurves(text, range, title);
      if (!Array.isArray(curves)) return { ok: false, error: curves.error };
      return { ok: true, result: { curves, expression: text, title, aspect: "equal" } };
    }
    const curves = explicitCurves(text, range.xMin ?? -5, range.xMax ?? 5, `y = ${text}`, "x");
    return Array.isArray(curves)
      ? { ok: true, result: { curves, expression: text, title: `y = ${text}` } }
      : { ok: false, error: curves.error };
  }

  const lhs = parts[0]!.trim();
  const rhs = parts[1]!.trim();
  if (!lhs || !rhs) return { ok: false, error: "等号两边都要有内容" };
  if ((lhs === "y" || lhs === "f(x)") && !hasVariable(rhs, "y")) {
    const curves = explicitCurves(rhs, range.xMin ?? -5, range.xMax ?? 5, `y = ${rhs}`, "x");
    return Array.isArray(curves) ? { ok: true, result: { curves, expression: rhs, title: `y = ${rhs}` } } : { ok: false, error: curves.error };
  }
  if (lhs === "x" && !hasVariable(rhs, "x")) {
    const curves = explicitCurves(rhs, range.yMin ?? -5, range.yMax ?? 5, `x = ${rhs}`, "y");
    return Array.isArray(curves) ? { ok: true, result: { curves, expression: rhs, title: `x = ${rhs}`, aspect: "equal", aspectAxis: "y" } } : { ok: false, error: curves.error };
  }

  const source = `(${lhs}) - (${rhs})`;
  const title = `${lhs} = ${rhs}`;
  if (!hasVariable(source, "x") && !hasVariable(source, "y")) return { ok: false, error: "方程里没有 x 或 y" };
  const curves = implicitCurves(source, range, title);
  if (!Array.isArray(curves)) return { ok: false, error: curves.error };
  return { ok: true, result: { curves, expression: title, title, aspect: "equal" } };
}
