import type { ComponentEditorSpec, ComponentRecipe, Diagnostic, GeometryPoint, GeometryShape, KernelNode } from "@aniany/contracts";
import { GeometryShapeSchema } from "@aniany/contracts";
import { TEXT_TOKEN_SIZE } from "@aniany/core";
import { defineComponent } from "./define-component";

/**
 * 几何图组件：点 / 线段 / 多边形 / 圆 / 自由标注，坐标按 viewBox 的数学坐标（y 向上）。
 * 只负责把结构化几何展开成内核图元；角度、相似等推导留在上层。
 */

export type GeometryProps = GeometryShape;

const DEFAULT_VIEW_BOX = { width: 420, height: 300 };
const PADDING = 28;
const POINT_RADIUS = 4;
const LABEL_SIZE = TEXT_TOKEN_SIZE["text.label"]!;
const LINE_WIDTH = 2;
const DASH = [8, 6];

const geometryEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.geometry.title",
  defaults: {
    viewBox: DEFAULT_VIEW_BOX,
    points: [
      { id: "A", x: 60, y: 40, label: "A" },
      { id: "B", x: 360, y: 40, label: "B" },
      { id: "C", x: 60, y: 240, label: "C" },
    ],
    segments: [
      { from: "A", to: "B" },
      { from: "B", to: "C" },
      { from: "C", to: "A" },
      { from: "C", to: "B", dashed: true, label: "4" },
    ],
  },
  presets: [
    {
      id: "right-triangle",
      labelKey: "editor.preset.geometry.triangle",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 60, y: 40, label: "A" },
          { id: "B", x: 360, y: 40, label: "B" },
          { id: "C", x: 60, y: 240, label: "C" },
        ],
        segments: [
          { from: "A", to: "B", label: "3" },
          { from: "C", to: "A", label: "4" },
          { from: "C", to: "B", label: "5" },
        ],
      },
    },
    {
      id: "circle-chord",
      labelKey: "editor.preset.geometry.circle",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "O", x: 210, y: 150 },
          { id: "A", x: 90, y: 150, label: "A" },
          { id: "B", x: 330, y: 150, label: "B" },
        ],
        circles: [{ center: "O", radius: 120 }],
        segments: [{ from: "A", to: "B", label: "弦" }],
      },
    },
    {
      id: "isosceles-triangle",
      labelKey: "editor.preset.geometry.isosceles",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 210, y: 260, label: "A" },
          { id: "B", x: 60, y: 50, label: "B" },
          { id: "C", x: 360, y: 50, label: "C" },
          { id: "D", x: 210, y: 50 },
        ],
        segments: [
          { from: "A", to: "B", label: "5" },
          { from: "A", to: "C", label: "5" },
          { from: "B", to: "C", label: "6" },
          { from: "A", to: "D", dashed: true, label: "h" },
        ],
      },
    },
    {
      id: "equilateral-triangle",
      labelKey: "editor.preset.geometry.equilateral",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 210, y: 275, label: "A" },
          { id: "B", x: 80, y: 50, label: "B" },
          { id: "C", x: 340, y: 50, label: "C" },
          { id: "D", x: 210, y: 50 },
        ],
        segments: [
          { from: "A", to: "B", label: "6" },
          { from: "A", to: "C", label: "6" },
          { from: "B", to: "C", label: "6" },
          { from: "A", to: "D", dashed: true, label: "h" },
        ],
      },
    },
    {
      id: "square-diagonal",
      labelKey: "editor.preset.geometry.square",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 90, y: 260, label: "A" },
          { id: "B", x: 310, y: 260, label: "B" },
          { id: "C", x: 310, y: 40, label: "C" },
          { id: "D", x: 90, y: 40, label: "D" },
        ],
        polygons: [{ points: ["A", "B", "C", "D"] }],
        segments: [
          { from: "A", to: "B", label: "5" },
          { from: "B", to: "C", label: "5" },
          { from: "C", to: "D", label: "5" },
          { from: "D", to: "A", label: "5" },
          { from: "A", to: "C", dashed: true, label: "d" },
        ],
      },
    },
    {
      id: "rectangle-diagonal",
      labelKey: "editor.preset.geometry.rectangle",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 70, y: 240, label: "A" },
          { id: "B", x: 350, y: 240, label: "B" },
          { id: "C", x: 350, y: 60, label: "C" },
          { id: "D", x: 70, y: 60, label: "D" },
        ],
        polygons: [{ points: ["A", "B", "C", "D"] }],
        segments: [
          { from: "A", to: "B", label: "8" },
          { from: "B", to: "C", label: "4" },
          { from: "C", to: "D" },
          { from: "D", to: "A" },
          { from: "A", to: "C", dashed: true, label: "d" },
        ],
      },
    },
    {
      id: "parallelogram-height",
      labelKey: "editor.preset.geometry.parallelogram",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 70, y: 230, label: "A" },
          { id: "B", x: 270, y: 230, label: "B" },
          { id: "C", x: 350, y: 60, label: "C" },
          { id: "D", x: 150, y: 60, label: "D" },
          { id: "F", x: 150, y: 230 },
        ],
        polygons: [{ points: ["A", "B", "C", "D"] }],
        segments: [
          { from: "A", to: "B", label: "6" },
          { from: "B", to: "C" },
          { from: "C", to: "D" },
          { from: "D", to: "A" },
          { from: "D", to: "F", dashed: true, label: "h" },
        ],
      },
    },
    {
      id: "trapezoid-height",
      labelKey: "editor.preset.geometry.trapezoid",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 100, y: 240, label: "A" },
          { id: "B", x: 320, y: 240, label: "B" },
          { id: "C", x: 300, y: 60, label: "C" },
          { id: "D", x: 60, y: 60, label: "D" },
          { id: "F", x: 300, y: 240 },
        ],
        polygons: [{ points: ["A", "B", "C", "D"] }],
        segments: [
          { from: "A", to: "B", label: "上底" },
          { from: "B", to: "C" },
          { from: "C", to: "D", label: "下底" },
          { from: "D", to: "A" },
          { from: "C", to: "F", dashed: true, label: "h" },
        ],
      },
    },
    {
      id: "rhombus-diagonals",
      labelKey: "editor.preset.geometry.rhombus",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 210, y: 260, label: "A" },
          { id: "B", x: 340, y: 150, label: "B" },
          { id: "C", x: 210, y: 40, label: "C" },
          { id: "D", x: 80, y: 150, label: "D" },
        ],
        polygons: [{ points: ["A", "B", "C", "D"] }],
        segments: [
          { from: "A", to: "B" },
          { from: "B", to: "C" },
          { from: "C", to: "D" },
          { from: "D", to: "A" },
          { from: "A", to: "C", dashed: true },
          { from: "B", to: "D", dashed: true },
        ],
        labels: [
          { text: "AC = 6", x: 224, y: 166 },
          { text: "BD = 8", x: 96, y: 166 },
        ],
      },
    },
    {
      id: "hexagon-circumcircle",
      labelKey: "editor.preset.geometry.hexagon",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "O", x: 210, y: 150 },
          { id: "A", x: 330, y: 150, label: "A" },
          { id: "B", x: 270, y: 254, label: "B" },
          { id: "C", x: 150, y: 254, label: "C" },
          { id: "D", x: 90, y: 150, label: "D" },
          { id: "E", x: 150, y: 46, label: "E" },
          { id: "F", x: 270, y: 46, label: "F" },
        ],
        polygons: [{ points: ["A", "B", "C", "D", "E", "F"] }],
        circles: [{ center: "O", radius: 120, dashed: true }],
        segments: [
          { from: "A", to: "B" },
          { from: "B", to: "C" },
          { from: "C", to: "D" },
          { from: "D", to: "E" },
          { from: "E", to: "F" },
          { from: "F", to: "A" },
          { from: "O", to: "A", dashed: true, label: "R" },
        ],
      },
    },
    {
      id: "inscribed-triangle",
      labelKey: "editor.preset.geometry.inscribed",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "O", x: 210, y: 150 },
          { id: "A", x: 100, y: 150, label: "A" },
          { id: "B", x: 265, y: 245, label: "B" },
          { id: "C", x: 265, y: 55, label: "C" },
        ],
        circles: [{ center: "O", radius: 110 }],
        segments: [
          { from: "A", to: "B" },
          { from: "B", to: "C" },
          { from: "C", to: "A" },
          { from: "O", to: "A", dashed: true, label: "R" },
        ],
      },
    },
    {
      id: "circle-tangent",
      labelKey: "editor.preset.geometry.tangent",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "O", x: 170, y: 150 },
          { id: "T", x: 170, y: 250, label: "T" },
          { id: "P", x: 340, y: 250, label: "P" },
        ],
        circles: [{ center: "O", radius: 100 }],
        segments: [
          { from: "O", to: "T", label: "r" },
          { from: "T", to: "P", label: "切线" },
          { from: "O", to: "P", dashed: true, label: "OP" },
        ],
        labels: [{ text: "90°", x: 182, y: 226 }],
      },
    },
    {
      id: "two-circles",
      labelKey: "editor.preset.geometry.twoCircles",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "O1", x: 160, y: 150, label: "O₁" },
          { id: "O2", x: 260, y: 150, label: "O₂" },
          { id: "A", x: 210, y: 236.6, label: "A" },
          { id: "B", x: 210, y: 63.4, label: "B" },
        ],
        circles: [
          { center: "O1", radius: 100 },
          { center: "O2", radius: 100 },
        ],
        segments: [
          { from: "A", to: "B" },
          { from: "O1", to: "O2", dashed: true },
        ],
        labels: [{ text: "公共弦", x: 224, y: 110 }],
      },
    },
    {
      id: "triangle-midsegment",
      labelKey: "editor.preset.geometry.midsegment",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 210, y: 260, label: "A" },
          { id: "B", x: 60, y: 50, label: "B" },
          { id: "C", x: 360, y: 50, label: "C" },
          { id: "D", x: 135, y: 155, label: "D" },
          { id: "E", x: 285, y: 155, label: "E" },
        ],
        segments: [
          { from: "A", to: "B" },
          { from: "B", to: "C" },
          { from: "C", to: "A" },
          { from: "D", to: "E", dashed: true, label: "中位线" },
        ],
      },
    },
    {
      id: "triangle-circumcircle",
      labelKey: "editor.preset.geometry.circumcircle",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 210, y: 260, label: "A" },
          { id: "B", x: 90, y: 80, label: "B" },
          { id: "C", x: 330, y: 80, label: "C" },
          { id: "O", x: 210, y: 130, label: "O" },
        ],
        circles: [{ center: "O", radius: 130 }],
        segments: [
          { from: "A", to: "B" },
          { from: "B", to: "C" },
          { from: "C", to: "A" },
          { from: "O", to: "A", dashed: true, label: "R" },
        ],
      },
    },
    {
      id: "triangle-incircle",
      labelKey: "editor.preset.geometry.incircle",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 210, y: 250, label: "A" },
          { id: "B", x: 70, y: 50, label: "B" },
          { id: "C", x: 350, y: 50, label: "C" },
          { id: "O", x: 210, y: 123, label: "O" },
          { id: "T", x: 210, y: 50 },
        ],
        circles: [{ center: "O", radius: 73 }],
        segments: [
          { from: "A", to: "B" },
          { from: "B", to: "C" },
          { from: "C", to: "A" },
          { from: "O", to: "T", dashed: true, label: "r" },
        ],
      },
    },
    {
      id: "similar-triangles",
      labelKey: "editor.preset.geometry.similar",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 50, y: 60, label: "A" },
          { id: "B", x: 190, y: 60, label: "B" },
          { id: "C", x: 50, y: 220, label: "C" },
          { id: "D", x: 240, y: 60, label: "D" },
          { id: "E", x: 320, y: 60, label: "E" },
          { id: "F", x: 240, y: 140, label: "F" },
        ],
        polygons: [
          { points: ["A", "B", "C"], fill: false },
          { points: ["D", "E", "F"], fill: false },
        ],
        labels: [{ text: "△ABC ∽ △DEF", x: 92, y: 270 }],
      },
    },
    {
      id: "circle-diameter",
      labelKey: "editor.preset.geometry.diameter",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "O", x: 210, y: 150 },
          { id: "A", x: 90, y: 150, label: "A" },
          { id: "B", x: 330, y: 150, label: "B" },
          { id: "C", x: 210, y: 270, label: "C" },
        ],
        circles: [{ center: "O", radius: 120 }],
        segments: [
          { from: "A", to: "B" },
          { from: "A", to: "C" },
          { from: "C", to: "B" },
        ],
        labels: [
          { text: "AB 为直径", x: 148, y: 122 },
          { text: "90°", x: 200, y: 238 },
        ],
      },
    },
    {
      id: "tangent-lengths",
      labelKey: "editor.preset.geometry.tangentLengths",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "O", x: 150, y: 150, label: "O" },
          { id: "P", x: 330, y: 150, label: "P" },
          { id: "T1", x: 195, y: 227.9, label: "T₁" },
          { id: "T2", x: 195, y: 72.1, label: "T₂" },
        ],
        circles: [{ center: "O", radius: 90 }],
        segments: [
          { from: "O", to: "T1", label: "r" },
          { from: "O", to: "T2", label: "r" },
          { from: "P", to: "T1", label: "切线" },
          { from: "P", to: "T2" },
        ],
        labels: [{ text: "PA = PB", x: 236, y: 258 }],
      },
    },
    {
      id: "pentagon-diagonals",
      labelKey: "editor.preset.geometry.pentagon",
      props: {
        viewBox: DEFAULT_VIEW_BOX,
        points: [
          { id: "A", x: 210, y: 270, label: "A" },
          { id: "B", x: 95.9, y: 187.1, label: "B" },
          { id: "C", x: 139.5, y: 52.9, label: "C" },
          { id: "D", x: 280.5, y: 52.9, label: "D" },
          { id: "E", x: 324.1, y: 187.1, label: "E" },
        ],
        polygons: [{ points: ["A", "B", "C", "D", "E"], fill: false }],
        segments: [
          { from: "A", to: "C" },
          { from: "A", to: "D" },
          { from: "B", to: "D" },
          { from: "B", to: "E" },
          { from: "C", to: "E" },
        ],
      },
    },
  ],
  fields: [
    { path: "/viewBox", labelKey: "editor.field.canvas", control: "object" },
    { path: "/points", labelKey: "editor.field.points", control: "list" },
    { path: "/segments", labelKey: "editor.field.segments", control: "list" },
    { path: "/polygons", labelKey: "editor.field.polygons", control: "list", advanced: true },
    { path: "/circles", labelKey: "editor.field.circles", control: "list", advanced: true },
    { path: "/labels", labelKey: "editor.field.freeLabels", control: "list", advanced: true },
  ],
};

const round = (n: number) => Math.round(n * 10) / 10;

function validate(props: unknown): Diagnostic[] {
  const p = props as GeometryProps;
  const issues: Diagnostic[] = [];
  const points = new Map((p.points ?? []).map((point) => [point.id, point]));
  const push = (code: string, message: string, targetRef?: string) =>
    issues.push({ code, severity: "error", message, ...(targetRef ? { targetRef } : {}) });
  for (const segment of p.segments ?? []) {
    for (const ref of [segment.from, segment.to]) {
      if (!points.has(ref)) push("GEOMETRY_UNKNOWN_POINT", `线段引用了不存在的点：${ref}`, segment.id);
    }
  }
  for (const polygon of p.polygons ?? []) {
    for (const ref of polygon.points) {
      if (!points.has(ref)) push("GEOMETRY_UNKNOWN_POINT", `多边形引用了不存在的点：${ref}`, polygon.id);
    }
  }
  for (const circle of p.circles ?? []) {
    if (!points.has(circle.center)) push("GEOMETRY_UNKNOWN_POINT", `圆引用了不存在的圆心：${circle.center}`, circle.id);
  }
  return issues;
}

export function geometryRecipe(type = "geometry"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: GeometryShapeSchema,
    editor: geometryEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.none",
    rendererCapabilities: ["renderer.web", "path", "ellipse", "text", "group", "transform", "stroke.dash"],
    semanticCategory: "geometry",
    implements: ["visual.geometry"],
    validate,

    measure(props) {
      const viewBox = (props as GeometryProps).viewBox ?? DEFAULT_VIEW_BOX;
      return { width: Math.ceil(viewBox.width + PADDING * 2), height: Math.ceil(viewBox.height + PADDING * 2) };
    },

    expand(props, ctx) {
      const p = props as GeometryProps;
      const viewBox = p.viewBox ?? DEFAULT_VIEW_BOX;
      const sx = (x: number) => PADDING + x;
      const sy = (y: number) => PADDING + viewBox.height - y;
      const pointById = new Map((p.points ?? []).map((point) => [point.id, point]));
      const children: KernelNode[] = [];

      const stroke = (id: string, d: string, token: string, dashed?: boolean): KernelNode => ({
        kind: "leaf",
        id: ctx.ref(id),
        shape: { kind: "path", d },
        paint: [{ kind: "stroke", token, width: LINE_WIDTH, ...(dashed ? { dash: DASH } : {}) }],
      });
      const text = (id: string, value: string, x: number, y: number, token: string, color: string): KernelNode => ({
        kind: "transform",
        matrix: { a: 1, b: 0, c: 0, d: 1, e: round(x), f: round(y) },
        child: {
          kind: "leaf",
          id: ctx.ref(id),
          shape: { kind: "text", runs: [{ text: value }], style: { token, textAlign: "left" } },
          paint: [{ kind: "fill", token: color }],
        },
      });

      (p.polygons ?? []).forEach((polygon, index) => {
        const points = polygon.points.map((ref) => pointById.get(ref)).filter((point): point is GeometryPoint => point !== undefined);
        if (points.length < 3) return;
        const d = points.map((point, i) => `${i === 0 ? "M" : "L"}${round(sx(point.x))} ${round(sy(point.y))}`).join(" ") + " Z";
        children.push({
          kind: "leaf",
          id: ctx.ref(polygon.id ?? `polygon-${index}`),
          shape: { kind: "path", d },
          paint: [
            ...(polygon.fill === false ? [] : [{ kind: "fill" as const, token: "accent.primarySoft" }]),
            { kind: "stroke" as const, token: "accent.primary", width: LINE_WIDTH },
          ],
        });
      });

      (p.circles ?? []).forEach((circle, index) => {
        const center = pointById.get(circle.center);
        if (!center) return;
        children.push({
          kind: "transform",
          matrix: { a: 1, b: 0, c: 0, d: 1, e: round(sx(center.x) - circle.radius), f: round(sy(center.y) - circle.radius) },
          child: {
            kind: "leaf",
            id: ctx.ref(circle.id ?? `circle-${index}`),
            shape: { kind: "ellipse", size: { width: circle.radius * 2, height: circle.radius * 2 } },
            paint: [{ kind: "stroke", token: "line.strong", width: LINE_WIDTH, ...(circle.dashed ? { dash: DASH } : {}) }],
          },
        });
        if (circle.label) {
          children.push(text(`circle-${index}-label`, circle.label, sx(center.x), sy(center.y) - circle.radius - LABEL_SIZE - 6, "text.label", "text.secondary"));
        }
      });

      (p.segments ?? []).forEach((segment, index) => {
        const from = pointById.get(segment.from);
        const to = pointById.get(segment.to);
        if (!from || !to) return;
        const midX = (from.x + to.x) / 2;
        const midY = (from.y + to.y) / 2;
        const node = stroke(
          segment.id ?? `segment-${index}`,
          `M${round(sx(from.x))} ${round(sy(from.y))} L${round(sx(to.x))} ${round(sy(to.y))}`,
          "line.strong",
          segment.dashed
        );
        if (!segment.label) {
          children.push(node);
          return;
        }
        children.push(node);
        children.push(text(`segment-${index}-label`, segment.label, sx(midX) + 6, sy(midY) - LABEL_SIZE - 2, "text.label", "text.secondary"));
      });

      (p.points ?? []).forEach((point, index) => {
        children.push({
          kind: "transform",
          matrix: { a: 1, b: 0, c: 0, d: 1, e: round(sx(point.x) - POINT_RADIUS), f: round(sy(point.y) - POINT_RADIUS) },
          child: {
            kind: "leaf",
            id: ctx.ref(`point-${point.id}`),
            shape: { kind: "ellipse", size: { width: POINT_RADIUS * 2, height: POINT_RADIUS * 2 } },
            paint: [{ kind: "fill", token: "accent.primary" }],
          },
        });
        if (point.label) {
          children.push(text(`point-${point.id}-label`, point.label, sx(point.x) + POINT_RADIUS + 4, sy(point.y) - POINT_RADIUS - LABEL_SIZE - 2, "text.label", "text.primary"));
        }
      });

      (p.labels ?? []).forEach((label, index) => {
        children.push(text(label.id ?? `label-${index}`, label.text, sx(label.x), sy(label.y), "text.label", "text.secondary"));
      });

      return { kind: "group", id: ctx.ref("root"), children };
    },
  });
}
