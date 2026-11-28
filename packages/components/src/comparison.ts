import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, breakLines, measureText } from "@aniany/core";
import { defineComponent } from "./define-component";

/**
 * 对比栏（implements visual.compare）：顶部维度，下面按对象并列成栏。
 * 每栏是标题 + 要点；维度、各栏、底注都是可寻址部件，由时间轴逐拍出现。
 */

export interface ComparisonColumn {
  id: string;
  title: string;
  points: string[];
}

export interface ComparisonProps {
  dimensions?: string[];
  columns?: ComparisonColumn[];
  footer?: string;
  /** 行 × 列取值；dimensions 是行标签，columns 是列，空串表示该对象没有这个维度的事实。 */
  values?: string[][];
  /** 维度行作为独立 parts 暴露，供 composition 逐行聚焦；缺省不暴露。 */
  rowFocus?: boolean;
  /** columns = 顺序要点；matrix = 优势 / 短板 跨栏对齐；dimensions = 按维度逐行对齐。缺省 columns。 */
  mode?: "columns" | "matrix" | "dimensions";
}

const comparisonPropsSchema = z
  .object({
    dimensions: z.array(z.string()).optional(),
    columns: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          points: z.array(z.string()),
        })
      )
      .optional(),
    footer: z.string().optional(),
    values: z.array(z.array(z.string())).optional(),
    rowFocus: z.boolean().optional(),
    mode: z.enum(["columns", "matrix", "dimensions"]).optional(),
  })
  .passthrough();

const comparisonEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.comparison.title",
  defaults: {
    dimensions: ["能量密度", "成本", "安全性"],
    columns: [
      { id: "a", title: "方案 A", points: ["能量密度高", "成本较高"] },
      { id: "b", title: "方案 B", points: ["成本低", "能量密度低"] },
    ],
    footer: "按应用场景权衡。",
  },
  fields: [
    { path: "/dimensions", labelKey: "editor.field.dimensions", control: "list", itemControl: "text" },
    {
      path: "/columns",
      labelKey: "editor.field.columns",
      control: "list",
      fields: [
        { path: "/id", labelKey: "editor.field.id", control: "text", required: true },
        { path: "/title", labelKey: "editor.field.title", control: "text" },
        { path: "/points", labelKey: "editor.field.items", control: "list", itemControl: "multiline" },
      ],
    },
    { path: "/footer", labelKey: "editor.field.description", control: "multiline" },
  ],
};

const PADDING = 28;
const GAP = 24;
const CARD_PAD = 22;
const TITLE_TOKEN = "text.subtitle";
const BODY_TOKEN = "text.body";
const FOOTER_TOKEN = "text.body";
const INDEX_TOKEN = "text.small";
const TITLE_SIZE = TEXT_TOKEN_SIZE[TITLE_TOKEN]!;
const BODY_SIZE = TEXT_TOKEN_SIZE[BODY_TOKEN]!;
const INDEX_SIZE = TEXT_TOKEN_SIZE[INDEX_TOKEN]!;
const INDEX_GAP = 8;
const textWidth = (text: string, fontSize: number) => measureText(text, { fontSize }).width;
const TITLE_LINE = Math.round(TITLE_SIZE * LINE_HEIGHT_RATIO);
const BODY_LINE = Math.round(BODY_SIZE * LINE_HEIGHT_RATIO);
const BULLET = "• ";
const BULLET_INDENT = 22;
const LABEL_WIDTH = 96;
const LABEL_GAP = 16;
const DIMENSION_LABEL_WIDTH = 196;
const DIMENSION_LABEL_GAP = 16;
const ROW_GAP = 14;
const MIN_WIDTH = 720;
const MAX_WIDTH = 1600;

interface ComparisonLine {
  text: string;
  x: number;
  y: number;
  token: string;
  weight?: "bold";
  colorToken: string;
  /** 维度行分组：同一行的标签与单元格作为独立 part 出现。 */
  groupId?: string;
}

interface ColumnLayout {
  id: string;
  card: { x: number; y: number; width: number; height: number };
  lines: ComparisonLine[];
}

interface ComparisonLayout {
  width: number;
  height: number;
  dimensions?: { card: { x: number; y: number; width: number; height: number }; lines: ComparisonLine[] };
  columns: ColumnLayout[];
  matrixRows?: Array<{ label: string; y: number; colorToken: string }>;
  legend?: ComparisonLine;
  footer?: { card: { x: number; y: number; width: number; height: number }; lines: ComparisonLine[] };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function bulletRows(point: string, maxWidth: number): Array<{ text: string; dx: number }> {
  const whole = `${BULLET}${point}`;
  if (measureText(whole, { fontSize: BODY_SIZE }).width <= maxWidth) return [{ text: whole, dx: 0 }];
  const bulletWidth = measureText(BULLET, { fontSize: BODY_SIZE }).width;
  return breakLines(point, { fontSize: BODY_SIZE, maxWidth: maxWidth - bulletWidth }).map((line, index) =>
    index === 0 ? { text: `${BULLET}${line.text}`, dx: 0 } : { text: line.text, dx: bulletWidth }
  );
}

function splitPoints(points: string[]): { pros: string[]; cons: string[]; other: string[] } {
  const groups: { pros: string[]; cons: string[]; other: string[] } = { pros: [], cons: [], other: [] };
  for (const point of points) {
    if (point.startsWith("优势：")) groups.pros.push(point.slice("优势：".length));
    else if (point.startsWith("短板：")) groups.cons.push(point.slice("短板：".length));
    else groups.other.push(point);
  }
  return groups;
}

function branchRows(points: string[], width: number): Array<{ text: string; dx: number }> {
  return points.flatMap((point) => bulletRows(point, width));
}

function layoutComparison(p: ComparisonProps, maxWidth?: number): ComparisonLayout {
  const width = clamp(maxWidth ?? 1320, MIN_WIDTH, MAX_WIDTH);
  const inner = width - PADDING * 2;
  let y = PADDING;
  let dimensions: ComparisonLayout["dimensions"];
  const dimensionRows = p.mode === "dimensions" ? (p.dimensions ?? []) : [];
  if (p.mode !== "dimensions" && (p.dimensions ?? []).length > 0) {
    const text = (p.dimensions ?? []).join("  ·  ");
    const lines = breakLines(text, { fontSize: BODY_SIZE, maxWidth: inner - CARD_PAD * 2 }).map((line, index) => ({
      text: line.text,
      x: PADDING + CARD_PAD,
      y: y + CARD_PAD + index * BODY_LINE,
      token: BODY_TOKEN,
      colorToken: "text.secondary",
    }));
    const height = CARD_PAD * 2 + lines.length * BODY_LINE;
    dimensions = { card: { x: PADDING, y, width: inner, height }, lines };
    y += height + GAP;
  }

  const columns = p.columns ?? [];
  const columnWidth = columns.length > 0 ? (inner - GAP * (columns.length - 1)) / columns.length : inner;
  const columnTop = y;
  let columnHeight = 0;
  let columnLayouts: ColumnLayout[];
  let matrixRows: ComparisonLayout["matrixRows"];
  let legend: ComparisonLine | undefined;
  if (p.mode === "dimensions" && dimensionRows.length > 0 && (p.values?.length ?? 0) === dimensionRows.length && columns.length > 0) {
    const contentWidth = width - PADDING * 2 - DIMENSION_LABEL_WIDTH - DIMENSION_LABEL_GAP;
    const columnWidth = (contentWidth - GAP * (columns.length - 1)) / columns.length;
    const bodyWidth = columnWidth - CARD_PAD * 2;
    const indexOf = (index: number) => `对象 ${index + 1} / ${columns.length}`;
    const titles = columns.map((column, index) =>
      breakLines(column.title, {
        fontSize: TITLE_SIZE,
        maxWidth: Math.max(40, bodyWidth - textWidth(indexOf(index), INDEX_SIZE) - INDEX_GAP),
      }).map((line) => line.text)
    );
    const headerCount = Math.max(0, ...titles.map((lines) => lines.length));
    const rowsTop = columnTop + CARD_PAD + headerCount * TITLE_LINE + ROW_GAP;
    const rows = dimensionRows.map((dimension, rowIndex) => {
      const labelLines = breakLines(dimension, { fontSize: BODY_SIZE, maxWidth: DIMENSION_LABEL_WIDTH - CARD_PAD * 2 });
      const cells = columns.map((_, columnIndex) => breakLines(p.values?.[rowIndex]?.[columnIndex] || "—", { fontSize: BODY_SIZE, maxWidth: bodyWidth }));
      const lineCount = Math.max(labelLines.length, ...cells.map((lines) => lines.length));
      return { index: rowIndex, labelLines, cells, height: lineCount * BODY_LINE + ROW_GAP, y: 0 };
    });
    let rowY = rowsTop;
    for (const row of rows) {
      row.y = rowY;
      rowY += row.height;
    }
    const rowsHeight = rowY - rowsTop;
    columnHeight = CARD_PAD * 2 + headerCount * TITLE_LINE + ROW_GAP + rowsHeight;
    columnLayouts = columns.map((column, index) => {
      const x = PADDING + DIMENSION_LABEL_WIDTH + DIMENSION_LABEL_GAP + index * (columnWidth + GAP);
      const lines: ComparisonLine[] = [];
      const indexText = indexOf(index);
      lines.push({
        text: indexText,
        x: x + columnWidth - CARD_PAD - textWidth(indexText, INDEX_SIZE),
        y: columnTop + CARD_PAD,
        token: INDEX_TOKEN,
        weight: "bold",
        colorToken: "text.secondary",
      });
      titles[index]!.forEach((text, lineIndex) => {
        lines.push({ text, x: x + CARD_PAD, y: columnTop + CARD_PAD + lineIndex * TITLE_LINE, token: TITLE_TOKEN, weight: "bold", colorToken: "accent.primary" });
      });
      rows.forEach((row) => {
        row.cells[index]!.forEach((line, lineIndex) => {
          lines.push({ text: line.text, x: x + CARD_PAD, y: row.y + lineIndex * BODY_LINE, token: BODY_TOKEN, colorToken: "text.primary", groupId: `row-${row.index}-${column.id}` });
        });
      });
      return { id: column.id, card: { x, y: columnTop, width: columnWidth, height: columnHeight }, lines };
    });
    const labels: ComparisonLine[] = [
      { text: "比较维度", x: PADDING + CARD_PAD, y: columnTop + CARD_PAD, token: INDEX_TOKEN, weight: "bold", colorToken: "text.secondary" },
    ];
    rows.forEach((row) => {
      row.labelLines.forEach((line, lineIndex) => {
        labels.push({ text: line.text, x: PADDING + CARD_PAD, y: row.y + lineIndex * BODY_LINE, token: BODY_TOKEN, weight: "bold", colorToken: "text.secondary", groupId: `row-label-${row.index}` });
      });
    });
    dimensions = {
      card: { x: PADDING, y: columnTop, width: DIMENSION_LABEL_WIDTH, height: columnHeight },
      lines: labels,
    };
    if (dimensionRows.some((_, rowIndex) => columns.some((_, columnIndex) => !p.values?.[rowIndex]?.[columnIndex]))) {
      legend = { text: "— 表示缺少该维度事实", x: PADDING + CARD_PAD, y: columnTop + columnHeight + 6, token: INDEX_TOKEN, colorToken: "text.secondary" };
    }
  } else if (p.mode === "matrix" && columns.length > 0) {
    const contentX = PADDING + LABEL_WIDTH + LABEL_GAP;
    const contentWidth = width - PADDING * 2 - LABEL_WIDTH - LABEL_GAP;
    const matrixColumnWidth = columns.length > 0 ? (contentWidth - GAP * (columns.length - 1)) / columns.length : contentWidth;
    const bodyWidth = matrixColumnWidth - CARD_PAD * 2;
    const groups = columns.map((column) => splitPoints(column.points));
    const indexOf = (index: number) => `对象 ${index + 1} / ${columns.length}`;
    const titles = columns.map((column, index) =>
      breakLines(column.title, {
        fontSize: TITLE_SIZE,
        maxWidth: Math.max(40, bodyWidth - textWidth(indexOf(index), INDEX_SIZE) - INDEX_GAP),
      }).map((line) => line.text)
    );
    const pros = groups.map((group) => branchRows(group.pros, bodyWidth));
    const cons = groups.map((group) => branchRows(group.cons, bodyWidth));
    const other = groups.map((group) => branchRows(group.other, bodyWidth));
    const headerCount = Math.max(0, ...titles.map((lines) => lines.length));
    const row1 = Math.max(0, ...pros.map((rows) => rows.length));
    const row2 = Math.max(0, ...cons.map((rows) => rows.length));
    const row3 = Math.max(0, ...other.map((rows) => rows.length));
    const titleTop = columnTop + CARD_PAD;
    let next = titleTop + headerCount * TITLE_LINE;
    const prosTop = row1 > 0 ? next + Math.round(GAP * 0.4) : next;
    next = prosTop + row1 * BODY_LINE;
    const consTop = row2 > 0 ? next + Math.round(GAP * 0.4) : next;
    next = consTop + row2 * BODY_LINE;
    const otherTop = row3 > 0 ? next + Math.round(GAP * 0.4) : next;
    const contentHeight = headerCount * TITLE_LINE + (row1 > 0 ? Math.round(GAP * 0.4) + row1 * BODY_LINE : 0) + (row2 > 0 ? Math.round(GAP * 0.4) + row2 * BODY_LINE : 0) + (row3 > 0 ? Math.round(GAP * 0.4) + row3 * BODY_LINE : 0);
    columnHeight = CARD_PAD * 2 + contentHeight;
    matrixRows = [
      ...(row1 > 0 ? [{ label: "优势", y: prosTop, colorToken: "accent.primary" }] : []),
      ...(row2 > 0 ? [{ label: "短板", y: consTop, colorToken: "accent.error" }] : []),
      ...(row3 > 0 ? [{ label: "其他", y: otherTop, colorToken: "text.secondary" }] : []),
    ];
    columnLayouts = columns.map((column, index) => {
      const x = contentX + index * (matrixColumnWidth + GAP);
      const lines: ComparisonLine[] = [];
      const indexText = indexOf(index);
      lines.push({
        text: indexText,
        x: x + matrixColumnWidth - CARD_PAD - textWidth(indexText, INDEX_SIZE),
        y: titleTop,
        token: INDEX_TOKEN,
        weight: "bold",
        colorToken: "text.secondary",
      });
      titles[index]!.forEach((text, lineIndex) => {
        lines.push({ text, x: x + CARD_PAD, y: titleTop + lineIndex * TITLE_LINE, token: TITLE_TOKEN, weight: "bold", colorToken: "accent.primary" });
      });
      const place = (rows: Array<{ text: string; dx: number }>, top: number) => {
        rows.forEach((row, lineIndex) => {
          lines.push({ text: row.text, x: x + CARD_PAD + row.dx, y: top + lineIndex * BODY_LINE, token: BODY_TOKEN, colorToken: "text.primary" });
        });
      };
      if (row1 > 0) place(pros[index]!, prosTop);
      if (row2 > 0) place(cons[index]!, consTop);
      if (row3 > 0) place(other[index]!, otherTop);
      return { id: column.id, card: { x, y: columnTop, width: matrixColumnWidth, height: columnHeight }, lines };
    });
  } else {
    columnLayouts = columns.map((column, index) => {
      const x = PADDING + index * (columnWidth + GAP);
      const lines: ComparisonLine[] = [];
      let cursor = columnTop + CARD_PAD;
      const indexText = `对象 ${index + 1} / ${columns.length}`;
      lines.push({
        text: indexText,
        x: x + columnWidth - CARD_PAD - textWidth(indexText, INDEX_SIZE),
        y: cursor,
        token: INDEX_TOKEN,
        weight: "bold",
        colorToken: "text.secondary",
      });
      const titleWidth = Math.max(40, columnWidth - CARD_PAD * 2 - textWidth(indexText, INDEX_SIZE) - INDEX_GAP);
      for (const line of breakLines(column.title, { fontSize: TITLE_SIZE, maxWidth: titleWidth })) {
        lines.push({ text: line.text, x: x + CARD_PAD, y: cursor, token: TITLE_TOKEN, weight: "bold", colorToken: "accent.primary" });
        cursor += TITLE_LINE;
      }
      cursor += Math.round(GAP * 0.4);
      for (const point of column.points) {
        for (const row of bulletRows(point, columnWidth - CARD_PAD * 2)) {
          lines.push({ text: row.text, x: x + CARD_PAD + row.dx, y: cursor, token: BODY_TOKEN, colorToken: "text.primary" });
          cursor += BODY_LINE;
        }
      }
      const height = cursor + CARD_PAD - columnTop;
      columnHeight = Math.max(columnHeight, height);
      return { id: column.id, card: { x, y: columnTop, width: columnWidth, height }, lines };
    });
    for (const column of columnLayouts) column.card.height = columnHeight;
  }
  y += columnHeight;
  if (legend) y = Math.max(y, legend.y + Math.round(INDEX_SIZE * LINE_HEIGHT_RATIO)) + 8;

  let footer: ComparisonLayout["footer"];
  if (p.footer) {
    y += GAP;
    const lines = breakLines(p.footer, { fontSize: TEXT_TOKEN_SIZE[FOOTER_TOKEN]!, maxWidth: inner - CARD_PAD * 2 }).map((line, index) => ({
      text: line.text,
      x: PADDING + CARD_PAD,
      y: y + CARD_PAD + index * BODY_LINE,
      token: FOOTER_TOKEN,
      colorToken: "text.secondary",
    }));
    const height = CARD_PAD * 2 + lines.length * BODY_LINE;
    footer = { card: { x: PADDING, y, width: inner, height }, lines };
    y += height;
  }

  return {
    width,
    height: Math.round(y + PADDING),
    ...(dimensions ? { dimensions } : {}),
    columns: columnLayouts,
    ...(matrixRows ? { matrixRows } : {}),
    ...(legend ? { legend } : {}),
    ...(footer ? { footer } : {}),
  };
}

function textNode(id: string, line: ComparisonLine): KernelNode {
  return {
    kind: "transform",
    matrix: { a: 1, b: 0, c: 0, d: 1, e: line.x, f: line.y },
    child: {
      kind: "leaf",
      id,
      shape: { kind: "text", runs: [{ text: line.text }], style: { token: line.token, ...(line.weight ? { weight: line.weight } : {}) } },
      paint: [{ kind: "fill", token: line.colorToken }],
    },
  };
}

function panel(id: string, rect: { x: number; y: number; width: number; height: number }, fill: string): KernelNode {
  return {
    kind: "transform",
    matrix: { a: 1, b: 0, c: 0, d: 1, e: rect.x, f: rect.y },
    child: {
      kind: "leaf",
      id,
      shape: { kind: "rect", size: { width: rect.width, height: rect.height }, corner: 16 },
      paint: [
        { kind: "fill", token: fill },
        { kind: "stroke", token: "line.primary" },
        { kind: "shadow", token: "shadow.card" },
      ],
    },
  };
}

export function comparisonRecipe(type = "compare"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: comparisonPropsSchema,
    editor: comparisonEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "rect", "text", "group", "transform"],
    semanticCategory: "compare",
    implements: ["visual.compare"],

    measure(props, ctx) {
      const layout = layoutComparison(props as ComparisonProps, ctx?.maxWidth);
      return { width: layout.width, height: layout.height };
    },

    parts(props) {
      const p = props as ComparisonProps;
      return [
        ...((p.dimensions ?? []).length > 0 ? [{ name: "dimensions", enter: "fade" as const }] : []),
        ...(p.columns ?? []).map((column) => ({ name: `column-${column.id}`, enter: "fade" as const })),
        ...((p.mode === "dimensions" && p.rowFocus)
          ? (p.dimensions ?? []).flatMap((_, row) => [
              { name: `row-label-${row}`, enter: "fade" as const },
              ...(p.columns ?? []).map((column) => ({ name: `row-${row}-${column.id}`, enter: "fade" as const })),
            ])
          : []),
        ...(p.footer ? [{ name: "footer", enter: "fade" as const }] : []),
      ];
    },

    expand(props, ctx) {
      const layout = layoutComparison(props as ComparisonProps, ctx.maxWidth);
      const children: KernelNode[] = [];
      const grouped = (lines: ComparisonLine[], prefix: string): KernelNode[] => {
        const groups = new Map<string, ComparisonLine[]>();
        const plain: ComparisonLine[] = [];
        for (const line of lines) {
          if (line.groupId) groups.set(line.groupId, [...(groups.get(line.groupId) ?? []), line]);
          else plain.push(line);
        }
        return [
          ...plain.map((line, index) => textNode(ctx.ref(`${prefix}-line-${index}`), line)),
          ...[...groups].map(([id, groupLines]) => ({
            kind: "group" as const,
            id: ctx.ref(id),
            children: groupLines.map((line, index) => textNode(ctx.ref(`${id}-line-${index}`), line)),
          })),
        ];
      };
      if (layout.dimensions) {
        children.push({
          kind: "group",
          id: ctx.ref("dimensions"),
          children: [panel(ctx.ref("dimensions-panel"), layout.dimensions.card, "fill.soft"), ...grouped(layout.dimensions.lines, "dimensions")],
        });
      }
      (layout.matrixRows ?? []).forEach((row, index) => {
        children.push(textNode(ctx.ref(`row-${index}`), { text: row.label, x: PADDING, y: row.y, token: BODY_TOKEN, weight: "bold", colorToken: row.colorToken }));
      });
      for (const column of layout.columns) {
        children.push({
          kind: "group",
          id: ctx.ref(`column-${column.id}`),
          children: [panel(ctx.ref(`column-${column.id}-panel`), column.card, "fill.surface"), ...grouped(column.lines, `column-${column.id}`)],
        });
      }
      if (layout.legend) children.push(textNode(ctx.ref("legend"), layout.legend));
      if (layout.footer) {
        children.push({
          kind: "group",
          id: ctx.ref("footer"),
          children: [
            panel(ctx.ref("footer-panel"), layout.footer.card, "fill.soft"),
            ...layout.footer.lines.map((line, index) => textNode(ctx.ref(`footer-line-${index}`), line)),
          ],
        });
      }
      return { kind: "group", id: ctx.ref("root"), children };
    },
  });
}
