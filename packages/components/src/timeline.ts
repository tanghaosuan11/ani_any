import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, KernelNode } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, breakLines, measureText } from "@aniany/core";
import { defineComponent } from "./define-component";

/**
 * 时间轴（implements visual.timeline）：左侧一条轴，右侧逐条事件卡。
 * 事件按顺序排列，每个事件是可寻址部件，由时间轴逐拍显示 / 聚焦。
 */

export interface TimelineEvent {
  id: string;
  title: string;
  detail?: string;
  /** 轴上的短标记（如年份 / 时期）。 */
  marker?: string;
}

export interface TimelineProps {
  events?: TimelineEvent[];
}

const timelinePropsSchema = z
  .object({
    events: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          detail: z.string().optional(),
          marker: z.string().optional(),
        })
      )
      .optional(),
  })
  .passthrough();

const timelineEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.timeline.title",
  defaults: {
    events: [
      { id: "e1", marker: "605", title: "隋代：创立", detail: "隋炀帝设进士科，科举制正式形成。" },
      { id: "e2", marker: "唐", title: "唐代：完善", detail: "常科与殿试、武举逐步完备。" },
      { id: "e3", marker: "1905", title: "清末：废止", detail: "清廷废除科举，科举制退出历史舞台。" },
    ],
  },
  fields: [
    {
      path: "/events",
      labelKey: "editor.field.events",
      control: "list",
      fields: [
        { path: "/id", labelKey: "editor.field.id", control: "text", required: true },
        { path: "/marker", labelKey: "editor.field.marker", control: "text" },
        { path: "/title", labelKey: "editor.field.title", control: "text" },
        { path: "/detail", labelKey: "editor.field.detail", control: "multiline" },
      ],
    },
  ],
};

const PADDING = 24;
const AXIS_X = 28;
const DOT_SIZE = 14;
const CARD_X = 64;
const CARD_PAD = 16;
const EVENT_GAP = 18;
const AXIS_GAP = 36;
const MARKER_GAP = 6;
const TITLE_GAP = 6;
const MIN_WIDTH = 480;
const MAX_WIDTH = 1000;
const MAX_ALTERNATE_WIDTH = 1600;
const TITLE_TOKEN = "text.subtitle";
const BODY_TOKEN = "text.body";
const LABEL_TOKEN = "text.label";
const TITLE_SIZE = TEXT_TOKEN_SIZE[TITLE_TOKEN]!;
const BODY_SIZE = TEXT_TOKEN_SIZE[BODY_TOKEN]!;
const LABEL_SIZE = TEXT_TOKEN_SIZE[LABEL_TOKEN]!;
const TITLE_LINE = Math.round(TITLE_SIZE * LINE_HEIGHT_RATIO);
const BODY_LINE = Math.round(BODY_SIZE * LINE_HEIGHT_RATIO);
const MARKER_LINE = Math.round(LABEL_SIZE * LINE_HEIGHT_RATIO);

interface EventLine {
  text: string;
  x: number;
  y: number;
  token: string;
  weight?: "bold";
  colorToken: string;
}

interface EventLayout {
  id: string;
  card: { x: number; y: number; width: number; height: number };
  dot: { x: number; y: number };
  lines: EventLine[];
}

interface TimelineLayout {
  width: number;
  height: number;
  events: EventLayout[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function layoutTimeline(p: TimelineProps, maxWidth?: number): TimelineLayout {
  const total = (p.events ?? []).length;
  const requested = maxWidth ?? 900;
  // 4 个以上事件在宽画布上用左右交替，避免整条时间轴缩在中间。
  const alternate = total >= 4 && requested >= 900;
  const width = clamp(requested, MIN_WIDTH, alternate ? MAX_ALTERNATE_WIDTH : MAX_WIDTH);
  const axisX = alternate ? width / 2 : AXIS_X + DOT_SIZE / 2;
  const sideWidth = alternate ? axisX - AXIS_GAP - PADDING : 0;
  const events: EventLayout[] = [];
  let y = PADDING;

  for (const [index, event] of (p.events ?? []).entries()) {
    const lines: EventLine[] = [];
    let cursor = y + CARD_PAD;
    const progress = total > 1 ? `${index + 1} / ${total}` : undefined;
    const progressWidth = progress ? Math.ceil(measureText(progress, { fontSize: LABEL_SIZE }).width) : 0;
    const left = !alternate || index % 2 === 0;
    const cardX = alternate ? (left ? PADDING : axisX + AXIS_GAP) : CARD_X;
    const cardWidth = alternate ? sideWidth : width - CARD_X - PADDING;
    const innerWidth = cardWidth - CARD_PAD * 2;
    const titleMax = Math.max(80, innerWidth - (progress ? progressWidth + 12 : 0));
    if (event.marker) {
      lines.push({ text: event.marker, x: cardX + CARD_PAD, y: cursor, token: LABEL_TOKEN, weight: "bold", colorToken: "accent.primary" });
      cursor += MARKER_LINE + MARKER_GAP;
    }
    if (progress) {
      lines.push({ text: progress, x: cardX + cardWidth - CARD_PAD - progressWidth, y: y + CARD_PAD, token: LABEL_TOKEN, colorToken: "text.secondary" });
    }
    for (const line of breakLines(event.title, { fontSize: TITLE_SIZE, maxWidth: titleMax })) {
      lines.push({ text: line.text, x: cardX + CARD_PAD, y: cursor, token: TITLE_TOKEN, weight: "bold", colorToken: "text.primary" });
      cursor += TITLE_LINE;
    }
    if (event.detail) {
      cursor += TITLE_GAP;
      for (const line of breakLines(event.detail, { fontSize: BODY_SIZE, maxWidth: innerWidth })) {
        lines.push({ text: line.text, x: cardX + CARD_PAD, y: cursor, token: BODY_TOKEN, colorToken: "text.secondary" });
        cursor += BODY_LINE;
      }
    }
    const height = Math.round(cursor + CARD_PAD - y);
    events.push({
      id: event.id,
      card: { x: cardX, y, width: cardWidth, height },
      dot: { x: axisX, y: y + CARD_PAD + DOT_SIZE / 2 },
      lines,
    });
    y += height + EVENT_GAP;
  }

  const height = events.length > 0 ? Math.round(y - EVENT_GAP + PADDING) : PADDING * 2;
  return { width, height, events };
}

function textNode(id: string, line: EventLine): KernelNode {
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

export function timelineRecipe(type = "timeline"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: timelinePropsSchema,
    editor: timelineEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "rect", "text", "group", "transform"],
    semanticCategory: "timeline",
    implements: ["visual.timeline"],

    measure(props, ctx) {
      const layout = layoutTimeline(props as TimelineProps, ctx?.maxWidth);
      return { width: layout.width, height: layout.height };
    },

    parts(props) {
      return (props as TimelineProps).events?.map((event) => ({ name: `event-${event.id}`, enter: "fade" as const })) ?? [];
    },

    expand(props, ctx) {
      const layout = layoutTimeline(props as TimelineProps, ctx.maxWidth);
      const children: KernelNode[] = [];
      layout.events.forEach((event, index) => {
        const previous = layout.events[index - 1];
        const eventChildren: KernelNode[] = [];
        if (previous) {
          const top = previous.dot.y;
          eventChildren.push({
            kind: "transform",
            matrix: { a: 1, b: 0, c: 0, d: 1, e: event.dot.x - 1, f: top },
            child: {
              kind: "leaf",
              id: ctx.ref(`axis-${event.id}`),
              shape: { kind: "rect", size: { width: 2, height: Math.max(0, event.dot.y - top) }, corner: 1 },
              paint: [{ kind: "fill", token: "line.primary" }],
            },
          });
        }
        eventChildren.push(
          {
            kind: "transform",
            matrix: { a: 1, b: 0, c: 0, d: 1, e: event.dot.x - DOT_SIZE / 2, f: event.dot.y - DOT_SIZE / 2 },
            child: {
              kind: "leaf",
              id: ctx.ref(`dot-${event.id}`),
              shape: { kind: "rect", size: { width: DOT_SIZE, height: DOT_SIZE }, corner: DOT_SIZE / 2 },
              paint: [{ kind: "fill", token: "accent.primary" }],
            },
          },
          {
            kind: "transform",
            matrix: { a: 1, b: 0, c: 0, d: 1, e: event.card.x, f: event.card.y },
            child: {
              kind: "leaf",
              id: ctx.ref(`panel-${event.id}`),
              shape: { kind: "rect", size: { width: event.card.width, height: event.card.height }, corner: 16 },
              paint: [
                { kind: "fill", token: "fill.surface" },
                { kind: "stroke", token: "line.primary" },
                { kind: "shadow", token: "shadow.card" },
              ],
            },
          },
          ...event.lines.map((line, lineIndex) => textNode(ctx.ref(`${event.id}-line-${lineIndex}`), line))
        );
        children.push({ kind: "group", id: ctx.ref(`event-${event.id}`), children: eventChildren });
      });
      return { kind: "group", id: ctx.ref("root"), children };
    },
  });
}
