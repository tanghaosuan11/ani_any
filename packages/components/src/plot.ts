import type { CartesianPlot, ComponentEditorSpec, ComponentRecipe, KernelNode, NumberLinePlot } from "@aniany/contracts";
import { PlotFactSchema } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, measureText } from "@aniany/core";
import {
  CARTESIAN_HEIGHT,
  CARTESIAN_WIDTH,
  NUMBER_LINE_HEIGHT,
  NUMBER_LINE_PADDING_X,
  NUMBER_LINE_WIDTH,
  cartesianGeometry,
  numberLineGeometry,
} from "@aniany/figures";
import { defineComponent } from "./define-component";
import { circle } from "./symbol-helpers";

/**
 * 坐标图组件（implements visual.plot）：数轴区间 + 直角坐标系函数图像。
 *
 * 事实（区间 / 点 / 函数系数 / 范围）由 props 给出；刻度、采样、坐标系位置由 figures 的确定性引擎算，
 * 组件只负责把几何展开成内核节点，不解析主题色值与领域数据。
 */

const plotPropsSchema = PlotFactSchema;

const plotEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.plot.title",
  defaults: {
    kind: "cartesian",
    id: "plot-1",
    stepRef: "step-1",
    label: "y = x",
    curves: [{ kind: "polynomial", coefficients: [0, 1] }],
  },
  presets: [
    {
      id: "plot.cartesian",
      labelKey: "editor.preset.plot.cartesian",
      props: {
        kind: "cartesian",
        id: "plot-1",
        stepRef: "step-1",
        label: "y = x",
        curves: [{ kind: "polynomial", coefficients: [0, 1] }],
      },
    },
    {
      id: "plot.numberline",
      labelKey: "editor.preset.plot.numberline",
      props: {
        kind: "numberline",
        id: "plot-1",
        stepRef: "step-1",
        label: "x > 2",
        points: [{ value: 2, closed: false }],
        intervals: [{ from: 2, fromClosed: false }],
      },
    },
    {
      id: "plot.quadratic",
      labelKey: "editor.preset.plot.quadratic",
      props: {
        kind: "cartesian",
        id: "plot-1",
        stepRef: "step-1",
        label: "y = x²",
        curves: [{ kind: "polynomial", coefficients: [0, 0, 1] }],
      },
    },
    {
      id: "plot.sine",
      labelKey: "editor.preset.plot.sine",
      props: {
        kind: "cartesian",
        id: "plot-1",
        stepRef: "step-1",
        label: "y = sin x",
        curves: [{ kind: "trig", fn: "sin" }],
      },
    },
    {
      id: "plot.rational",
      labelKey: "editor.preset.plot.rational",
      props: {
        kind: "cartesian",
        id: "plot-1",
        stepRef: "step-1",
        label: "y = 1/x",
        curves: [{ kind: "rational", numerator: [1], denominator: [0, 1] }],
      },
    },
    {
      id: "plot.logarithm",
      labelKey: "editor.preset.plot.logarithm",
      props: {
        kind: "cartesian",
        id: "plot-1",
        stepRef: "step-1",
        label: "y = log₂ x",
        curves: [{ kind: "log", base: 2 }],
      },
    },
  ],
  fields: [
    { path: "/kind", labelKey: "editor.field.kind", control: "readonly" },
    { path: "/label", labelKey: "editor.field.plotLabel", control: "text" },
    { path: "/curves", labelKey: "editor.field.plotFunction", control: "plot-function", visibleWhen: { path: "/kind", equals: "cartesian" } },
    { path: "/variable", labelKey: "editor.field.variable", control: "text", advanced: true },
    { path: "/min", labelKey: "editor.field.min", control: "number", visibleWhen: { path: "/kind", equals: "numberline" } },
    { path: "/max", labelKey: "editor.field.max", control: "number", visibleWhen: { path: "/kind", equals: "numberline" } },
    { path: "/step", labelKey: "editor.field.step", control: "number", min: 0, visibleWhen: { path: "/kind", equals: "numberline" } },
    { path: "/xMin", labelKey: "editor.field.xMin", control: "number", visibleWhen: { path: "/kind", equals: "cartesian" } },
    { path: "/xMax", labelKey: "editor.field.xMax", control: "number", visibleWhen: { path: "/kind", equals: "cartesian" } },
    { path: "/yMin", labelKey: "editor.field.yMin", control: "number", visibleWhen: { path: "/kind", equals: "cartesian" } },
    { path: "/yMax", labelKey: "editor.field.yMax", control: "number", visibleWhen: { path: "/kind", equals: "cartesian" } },
    { path: "/intervals", labelKey: "editor.field.intervals", control: "object", advanced: true, visibleWhen: { path: "/kind", equals: "numberline" } },
    { path: "/points", labelKey: "editor.field.points", control: "object", advanced: true, visibleWhen: { path: "/kind", equals: "numberline" } },
    { path: "/curves", labelKey: "editor.field.curves", control: "object", advanced: true, visibleWhen: { path: "/kind", equals: "cartesian" } },
  ],
};

const TICK_SIZE = TEXT_TOKEN_SIZE["text.small"]!;
const LABEL_SIZE = TEXT_TOKEN_SIZE["text.label"]!;
const AXIS_WIDTH = 2;
const TICK_HALF = 6;
const ENDPOINT_RADIUS = 7;
const SEGMENT_WIDTH = 6;
const CURVE_WIDTH = 2.5;
const ARROW = 10;
const CURVE_TOKENS = ["accent.primary", "accent.highlight", "accent.success"];

const round = (n: number) => Math.round(n * 10) / 10;

function path(d: string, paint: { fill?: string; stroke?: string; width?: number }): KernelNode {
  return {
    kind: "leaf",
    shape: { kind: "path", d },
    paint: [
      ...(paint.fill ? [{ kind: "fill" as const, token: paint.fill }] : []),
      ...(paint.stroke ? [{ kind: "stroke" as const, token: paint.stroke, width: paint.width ?? 2 }] : []),
    ],
  };
}

function at(x: number, y: number, child: KernelNode): KernelNode {
  return { kind: "transform", matrix: { a: 1, b: 0, c: 0, d: 1, e: round(x), f: round(y) }, child };
}

function textAt(content: string, x: number, y: number, size: number, token: string, weight?: "bold"): KernelNode {
  return at(x, y, {
    kind: "leaf",
    shape: { kind: "text", runs: [{ text: content }], style: { fontSize: size, lineHeight: LINE_HEIGHT_RATIO, ...(weight ? { weight } : {}) } },
    paint: [{ kind: "fill", token }],
  });
}

/** 端点：closed = 实心；open = 背景色填充 + 描边空心（不能只描边，否则数轴线会穿过去）。 */
function endpoint(x: number, y: number, closed: boolean): KernelNode {
  return at(x, y, {
    kind: "leaf",
    shape: { kind: "path", d: circle(ENDPOINT_RADIUS) },
    paint: closed
      ? [{ kind: "fill", token: "accent.primary" }]
      : [
          { kind: "fill", token: "canvas.background" },
          { kind: "stroke", token: "accent.primary", width: 2.5 },
        ],
  });
}

function arrowHead(x: number, y: number, direction: "right" | "up"): KernelNode {
  const d =
    direction === "right"
      ? `M${round(x - ARROW)} ${round(y - ARROW * 0.6)} L${round(x)} ${round(y)} L${round(x - ARROW)} ${round(y + ARROW * 0.6)} Z`
      : `M${round(x - ARROW * 0.6)} ${round(y + ARROW)} L${round(x)} ${round(y)} L${round(x + ARROW * 0.6)} ${round(y + ARROW)} Z`;
  return path(d, { fill: "line.strong" });
}

function expandNumberLine(plot: NumberLinePlot, ctx: { ref: (id: string) => string }): KernelNode {
  const geometry = numberLineGeometry(plot);
  const children: KernelNode[] = [];

  if (plot.label) {
    children.push(textAt(plot.label, NUMBER_LINE_PADDING_X, 16, LABEL_SIZE, "text.primary", "bold"));
  }

  const left = NUMBER_LINE_PADDING_X - 8;
  const right = NUMBER_LINE_WIDTH - NUMBER_LINE_PADDING_X + 16;
  children.push(path(`M${round(left)} ${geometry.axisY} H${round(right - ARROW)}`, { stroke: "line.strong", width: AXIS_WIDTH }));
  children.push(arrowHead(right, geometry.axisY, "right"));

  geometry.ticks.forEach((tick, index) => {
    children.push({
      kind: "group",
      id: ctx.ref(`tick-${index}`),
      children: [path(`M${round(tick.x)} ${geometry.axisY - TICK_HALF} V${geometry.axisY + TICK_HALF}`, { stroke: "line.primary", width: 1.5 })],
    });
    const label = String(tick.value);
    children.push(textAt(label, tick.x - measureText(label, { fontSize: TICK_SIZE }).width / 2, geometry.axisY + TICK_HALF + 6, TICK_SIZE, "text.secondary"));
  });

  geometry.segments.forEach((segment, index) => {
    children.push({
      kind: "group",
      id: ctx.ref(`segment-${index}`),
      children: [
        path(`M${round(segment.x1)} ${geometry.axisY} H${round(segment.x2)}`, { stroke: "accent.primary", width: SEGMENT_WIDTH }),
        endpoint(segment.x1, geometry.axisY, segment.fromClosed),
        endpoint(segment.x2, geometry.axisY, segment.toClosed),
      ],
    });
  });

  geometry.markers.forEach((marker, index) => {
    const childrenAtMarker: KernelNode[] = [endpoint(marker.x, geometry.axisY, marker.closed)];
    if (marker.label) {
      childrenAtMarker.push(
        textAt(
          marker.label,
          marker.x - measureText(marker.label, { fontSize: TICK_SIZE }).width / 2,
          geometry.axisY - TICK_SIZE * LINE_HEIGHT_RATIO - 10,
          TICK_SIZE,
          "text.primary"
        )
      );
    }
    children.push({ kind: "group", id: ctx.ref(`point-${index}`), children: childrenAtMarker });
  });

  if (plot.variable) {
    children.push(textAt(plot.variable, right + 6, geometry.axisY - LABEL_SIZE * LINE_HEIGHT_RATIO, LABEL_SIZE, "text.secondary"));
  }

  return { kind: "group", id: ctx.ref("root"), children };
}

function expandCartesian(plot: CartesianPlot, ctx: { ref: (id: string) => string }): KernelNode {
  const geometry = cartesianGeometry(plot);
  const { plot: rect } = geometry;
  const children: KernelNode[] = [];
  const xAxisY = geometry.yRange.min <= 0 && geometry.yRange.max >= 0 ? geometry.yOf(0) : rect.y + rect.height;
  const yAxisX = geometry.xRange.min <= 0 && geometry.xRange.max >= 0 ? geometry.xOf(0) : rect.x;

  if (plot.label) children.push(textAt(plot.label, rect.x, 4, LABEL_SIZE, "text.primary", "bold"));

  children.push(path(`M${round(rect.x)} ${round(xAxisY)} H${round(rect.x + rect.width + ARROW - 4)}`, { stroke: "line.strong", width: AXIS_WIDTH }));
  children.push(arrowHead(rect.x + rect.width + ARROW - 4, xAxisY, "right"));
  children.push(path(`M${round(yAxisX)} ${round(rect.y + rect.height)} V${round(rect.y - ARROW + 4)}`, { stroke: "line.strong", width: AXIS_WIDTH }));
  children.push(arrowHead(yAxisX, rect.y - ARROW + 4, "up"));

  geometry.xTicks.forEach((tick, index) => {
    if (Math.abs(tick.value) < 1e-9) return;
    const label = String(tick.value);
    children.push({
      kind: "group",
      id: ctx.ref(`xtick-${index}`),
      children: [
        path(`M${round(tick.pos)} ${round(xAxisY - TICK_HALF)} V${round(xAxisY + TICK_HALF)}`, { stroke: "line.primary", width: 1.5 }),
        textAt(label, tick.pos - measureText(label, { fontSize: TICK_SIZE }).width / 2, xAxisY + TICK_HALF + 4, TICK_SIZE, "text.secondary"),
      ],
    });
  });

  geometry.yTicks.forEach((tick, index) => {
    if (Math.abs(tick.value) < 1e-9) return;
    const label = String(tick.value);
    children.push({
      kind: "group",
      id: ctx.ref(`ytick-${index}`),
      children: [
        path(`M${round(yAxisX - TICK_HALF)} ${round(tick.pos)} H${round(yAxisX + TICK_HALF)}`, { stroke: "line.primary", width: 1.5 }),
        textAt(label, yAxisX - measureText(label, { fontSize: TICK_SIZE }).width - 8, tick.pos - TICK_SIZE / 2, TICK_SIZE, "text.secondary"),
      ],
    });
  });

  geometry.curves.forEach((curve, curveIndex) => {
    curve.segments.forEach((segment, segmentIndex) => {
      const d = segment.map((point, index) => `${index === 0 ? "M" : "L"}${round(point.x)} ${round(point.y)}`).join(" ");
      children.push({
        kind: "group",
        id: ctx.ref(`curve-${curveIndex}-${segmentIndex}`),
        children: [path(d, { stroke: CURVE_TOKENS[curveIndex % CURVE_TOKENS.length]!, width: CURVE_WIDTH })],
      });
    });
  });

  if (plot.variable) {
    children.push(textAt(plot.variable, rect.x + rect.width + ARROW + 2, xAxisY + 4, LABEL_SIZE, "text.secondary"));
  }
  children.push(textAt("y", yAxisX + 8, rect.y - ARROW - LABEL_SIZE * LINE_HEIGHT_RATIO + 6, LABEL_SIZE, "text.secondary"));

  return { kind: "group", id: ctx.ref("root"), children };
}

export function plotRecipe(type = "plot"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: plotPropsSchema,
    editor: plotEditor,
    styleNamespaces: ["ui", "chart"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "path", "text", "group", "transform"],
    semanticCategory: "plot",
    implements: ["visual.plot"],

    measure(props) {
      const plot = props as NumberLinePlot | CartesianPlot;
      return plot.kind === "cartesian"
        ? { width: CARTESIAN_WIDTH, height: CARTESIAN_HEIGHT }
        : { width: NUMBER_LINE_WIDTH, height: NUMBER_LINE_HEIGHT };
    },

    expand(props, ctx) {
      const plot = props as NumberLinePlot | CartesianPlot;
      return plot.kind === "cartesian" ? expandCartesian(plot, ctx) : expandNumberLine(plot, ctx);
    },
  });
}
