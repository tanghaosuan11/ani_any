import { z } from "zod";
import type { ComponentEditorSpec, ComponentRecipe, FlowNode, KernelNode } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, breakLines, measureText } from "@aniany/core";
import { defineComponent } from "./define-component";

/**
 * 当前步骤卡（implements visual.procedure-step）：进度角标 + 种类 + 标题 + 详情 + 进度点。
 * 只处理一个步骤的事实；进度跟着卡片走，不额外生成进度节点。
 */

export interface ProcedureStepProps {
  title?: string;
  detail?: string;
  kind?: FlowNode["kind"];
  /** 讲解语境：操作流程用「准备/步骤/完成」，解题用「已知/计算/结论」。 */
  mode?: "procedure" | "solve";
  /** 当前第几步 / 共几步（1 起）。缺省不画角标与进度点。 */
  index?: number;
  total?: number;
  /** 紧凑：只留标题与角标，详情不显示。 */
  compact?: boolean;
  /** 底部进度点；缺省在有 index/total 时显示。 */
  progress?: boolean;
}

const procedureStepPropsSchema = z
  .object({
    title: z.string().optional(),
    detail: z.string().optional(),
    kind: z.enum(["given", "step", "decision", "result", "wrong"]).optional(),
    mode: z.enum(["procedure", "solve"]).optional(),
    index: z.number().int().positive().optional(),
    total: z.number().int().positive().optional(),
    compact: z.boolean().optional(),
    progress: z.boolean().optional(),
  })
  .passthrough();

const procedureStepEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.procedureStep.title",
  defaults: {
    title: "打出一张同色或同数字的牌",
    detail: "没有可出的牌就摸一张，摸到能出立即打",
    kind: "step",
    index: 2,
    total: 5,
  },
  presets: [
    {
      id: "procedure-step.focus",
      labelKey: "editor.preset.procedureStep.focus",
      props: { title: "打出一张同色或同数字的牌", detail: "没有可出的牌就摸一张，摸到能出立即打", kind: "step", index: 2, total: 5 },
    },
    {
      id: "procedure-step.compact",
      labelKey: "editor.preset.procedureStep.compact",
      props: { title: "摸牌", kind: "step", index: 3, total: 5, compact: true },
    },
  ],
  fields: [
    { path: "/title", labelKey: "editor.field.title", control: "text" },
    { path: "/detail", labelKey: "editor.field.detail", control: "multiline" },
    {
      path: "/kind",
      labelKey: "editor.field.kind",
      control: "select",
      options: [
        { value: "given", labelKey: "editor.option.flowKind.given" },
        { value: "step", labelKey: "editor.option.flowKind.step" },
        { value: "decision", labelKey: "editor.option.flowKind.decision" },
        { value: "result", labelKey: "editor.option.flowKind.result" },
        { value: "wrong", labelKey: "editor.option.flowKind.wrong" },
      ],
    },
    {
      path: "/mode",
      labelKey: "editor.field.mode",
      control: "select",
      options: [
        { value: "procedure", labelKey: "editor.option.procedureMode.procedure" },
        { value: "solve", labelKey: "editor.option.procedureMode.solve" },
      ],
    },
    { path: "/index", labelKey: "editor.field.index", control: "number", min: 1, advanced: true },
    { path: "/total", labelKey: "editor.field.total", control: "number", min: 1, advanced: true },
    { path: "/compact", labelKey: "editor.field.compact", control: "toggle", advanced: true },
    { path: "/progress", labelKey: "editor.field.progress", control: "toggle", advanced: true },
  ],
};

const PADDING = 28;
const ACCENT_W = 6;
const MIN_WIDTH = 360;
const MAX_WIDTH = 820;
const BADGE_HEIGHT = 26;
const BADGE_PAD = 12;
const GAP = 16;
const DOT_SIZE = 10;
const DOT_GAP = 8;
const DOT_TOP = 18;
const MAX_DOTS = 12;
const TITLE_TOKEN = "text.title";
const BODY_TOKEN = "text.body";
const LABEL_TOKEN = "text.label";
const TITLE_SIZE = TEXT_TOKEN_SIZE[TITLE_TOKEN]!;
const BODY_SIZE = TEXT_TOKEN_SIZE[BODY_TOKEN]!;
const LABEL_SIZE = TEXT_TOKEN_SIZE[LABEL_TOKEN]!;
const TITLE_LINE = Math.round(TITLE_SIZE * LINE_HEIGHT_RATIO);
const BODY_LINE = Math.round(BODY_SIZE * LINE_HEIGHT_RATIO);

const KIND_LABEL: Record<"procedure" | "solve", Record<FlowNode["kind"], string>> = {
  procedure: { given: "准备", step: "步骤", decision: "判断", result: "完成", wrong: "易错" },
  solve: { given: "已知", step: "计算", decision: "判断", result: "结论", wrong: "易错" },
};

const KIND_ACCENT: Record<FlowNode["kind"], string> = {
  given: "line.strong",
  step: "accent.primary",
  decision: "accent.highlight",
  result: "accent.success",
  wrong: "accent.error",
};

interface StepLine {
  text: string;
  x: number;
  y: number;
  token: string;
  weight?: "bold";
  colorToken: string;
}

interface StepLayout {
  width: number;
  height: number;
  accentToken: string;
  badge?: { text: string; width: number };
  kindLabel?: { text: string; x: number; colorToken: string };
  lines: StepLine[];
  dots?: { y: number; current: number; total: number };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function badgeTextOf(p: ProcedureStepProps): string | undefined {
  if (p.index === undefined || p.total === undefined) return undefined;
  return `第 ${p.index} / ${p.total} 步`;
}

function layoutStep(p: ProcedureStepProps, maxWidth?: number): StepLayout {
  const width = clamp(maxWidth ?? 640, MIN_WIDTH, MAX_WIDTH);
  const innerWidth = width - PADDING * 2;
  const accentToken = KIND_ACCENT[p.kind ?? "step"];
  const badgeText = badgeTextOf(p);
  const badge = badgeText ? { text: badgeText, width: Math.ceil(measureText(badgeText, { fontSize: LABEL_SIZE }).width) + BADGE_PAD * 2 } : undefined;
  const kindLabel = p.kind
    ? { text: KIND_LABEL[p.mode ?? "procedure"][p.kind], x: badge ? badge.width + GAP : 0, colorToken: accentToken }
    : undefined;
  const lines: StepLine[] = [];

  let y = PADDING;
  if (badge) y += BADGE_HEIGHT + GAP;
  const title = p.title?.trim();
  if (title) {
    for (const line of breakLines(title, { fontSize: TITLE_SIZE, maxWidth: innerWidth })) {
      lines.push({ text: line.text, x: PADDING, y, token: TITLE_TOKEN, weight: "bold", colorToken: "text.primary" });
      y += TITLE_LINE;
    }
  }
  const detail = p.detail?.trim();
  if (detail && !p.compact) {
    if (title) y += Math.round(GAP * 0.4);
    for (const line of breakLines(detail, { fontSize: BODY_SIZE, maxWidth: innerWidth })) {
      lines.push({ text: line.text, x: PADDING, y, token: BODY_TOKEN, colorToken: "text.secondary" });
      y += BODY_LINE;
    }
  }
  const showDots = (p.progress ?? true) && p.index !== undefined && p.total !== undefined && p.total > 0 && p.total <= MAX_DOTS;
  const dots = showDots ? { y: y + DOT_TOP, current: p.index!, total: p.total! } : undefined;
  if (dots) y = dots.y + DOT_SIZE;
  return {
    width,
    height: Math.round(y + PADDING),
    accentToken,
    ...(badge ? { badge } : {}),
    ...(kindLabel ? { kindLabel } : {}),
    lines,
    ...(dots ? { dots } : {}),
  };
}

function textNode(id: string, text: string, x: number, y: number, token: string, colorToken: string, weight?: "bold"): KernelNode {
  return {
    kind: "transform",
    matrix: { a: 1, b: 0, c: 0, d: 1, e: x, f: y },
    child: {
      kind: "leaf",
      id,
      shape: { kind: "text", runs: [{ text }], style: { token, ...(weight ? { weight } : {}) } },
      paint: [{ kind: "fill", token: colorToken }],
    },
  };
}

function dotColor(index: number, current: number): string {
  if (index < current - 1) return "accent.primary";
  if (index === current - 1) return "accent.highlight";
  return "fill.soft";
}

export function procedureStepRecipe(type = "procedure-step"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: procedureStepPropsSchema,
    editor: procedureStepEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "rect", "text", "group", "transform"],
    semanticCategory: "procedure-step",
    implements: ["visual.procedure-step"],

    measure(props, ctx) {
      const layout = layoutStep(props as ProcedureStepProps, ctx?.maxWidth);
      return { width: layout.width, height: layout.height };
    },

    expand(props, ctx) {
      const layout = layoutStep(props as ProcedureStepProps, ctx.maxWidth);
      const children: KernelNode[] = [
        {
          kind: "leaf",
          id: ctx.ref("panel"),
          shape: { kind: "rect", size: { width: layout.width, height: layout.height }, corner: 16 },
          paint: [
            { kind: "fill", token: "fill.surface" },
            { kind: "stroke", token: layout.accentToken, width: 2 },
            { kind: "shadow", token: "shadow.card" },
          ],
        },
        {
          kind: "leaf",
          id: ctx.ref("accent"),
          shape: { kind: "rect", size: { width: ACCENT_W, height: Math.max(0, layout.height - 2) }, corner: ACCENT_W / 2 },
          paint: [{ kind: "fill", token: layout.accentToken }],
        },
      ];
      if (layout.badge) {
        children.push({
          kind: "transform",
          matrix: { a: 1, b: 0, c: 0, d: 1, e: PADDING, f: PADDING },
          child: {
            kind: "leaf",
            id: ctx.ref("badge"),
            shape: { kind: "rect", size: { width: layout.badge.width, height: BADGE_HEIGHT }, corner: BADGE_HEIGHT / 2 },
            paint: [{ kind: "fill", token: "fill.soft" }],
          },
        });
        children.push(textNode(ctx.ref("badge-text"), layout.badge.text, PADDING + BADGE_PAD, PADDING + 4, LABEL_TOKEN, "text.secondary", "bold"));
      }
      if (layout.kindLabel) {
        children.push(textNode(ctx.ref("kind"), layout.kindLabel.text, PADDING + layout.kindLabel.x, PADDING + 4, LABEL_TOKEN, layout.kindLabel.colorToken, "bold"));
      }
      layout.lines.forEach((line, index) => {
        children.push(textNode(ctx.ref(`line-${index}`), line.text, line.x, line.y, line.token, line.colorToken, line.weight));
      });
      if (layout.dots) {
        for (let index = 0; index < layout.dots.total; index++) {
          children.push({
            kind: "transform",
            matrix: { a: 1, b: 0, c: 0, d: 1, e: PADDING + index * (DOT_SIZE + DOT_GAP), f: layout.dots.y },
            child: {
              kind: "leaf",
              id: ctx.ref(`dot-${index}`),
              shape: { kind: "rect", size: { width: DOT_SIZE, height: DOT_SIZE }, corner: DOT_SIZE / 2 },
              paint: [{ kind: "fill", token: dotColor(index, layout.dots.current) }],
            },
          });
        }
      }
      return { kind: "group", id: ctx.ref("root"), children };
    },
  });
}
