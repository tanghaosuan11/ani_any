import { z } from "zod";
import { EntityRefSchema, RelationRefSchema } from "@aniany/contracts";
import type { ComponentEditorSpec, ComponentRecipe, DiagramSpec, EntityRef, KernelNode, RelationRef, TextStyle } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, breakLines } from "@aniany/core";
import { defineComponent } from "./define-component";
import { buildRelationDiagram, relationDiagramRecipe } from "./relation";

/**
 * 知识卡片（implements visual.reference）：标题 + 关系图 + 概念与定义列表，画在一张带底色的卡片上。
 *
 * - 输入是事实（概念、定义、概念间关系），关系图与条目由组件从事实生成。
 * - 卡片宽度固定（基准单位），内容在卡片内折行；放到屏幕上多大由界面层布局统一缩放。
 * - 关系图复用关系图组件的构造、测量与展开，比卡片内宽还宽时整体缩小放进去。
 * - 不处理知识点的来源与出现时机。
 */

export interface KnowledgeCardProps {
  title?: string;
  concepts?: EntityRef[];
  relations?: RelationRef[];
  /** 关系类型 → 词（导演给出，composition 原样传下）；给了才在关系图上写边上词与图例。 */
  relationLabels?: Record<string, string>;
  /**
   * 显示什么（缺省 full）：full = 标题 + 关系图 + 概念与定义；compact = 标题 + 关系图 + 概念名（回看用，内容多也放得下）；
   * diagram = 只画关系图；concept = 关系图 + 当前概念与定义（focus 指定，讲解时逐条出现）。
   */
  mode?: "full" | "compact" | "diagram" | "concept" | "focus";
  /** concept 模式下当前概念；关系图仍画完整事实，只显示这一条定义。 */
  focus?: string;
  /** 讲解进度总数；>1 时右上角显示 "n / total"，每个 n 是独立部件。 */
  progress?: number;
  /** 进度前缀，如“概念”；由 composition 提供，组件不写自然语言。 */
  progressLabel?: string;
}

const knowledgeCardPropsSchema = z
  .object({
    title: z.string().optional(),
    concepts: z.array(EntityRefSchema).optional(),
    relations: z.array(RelationRefSchema).optional(),
    relationLabels: z.record(z.string(), z.string()).optional(),
    mode: z.enum(["full", "compact", "diagram", "concept", "focus"]).optional(),
    focus: z.string().min(1).optional(),
    progress: z.number().int().positive().optional(),
    progressLabel: z.string().optional(),
  })
  .passthrough();

const entryPropsSchema = z
  .object({
    icon: z.enum(["book", "paper"]).optional(),
    label: z.string().optional(),
  })
  .passthrough();

const entryEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.entry.title",
  defaults: { icon: "book", label: "Review" },
  fields: [
    {
      path: "/icon",
      labelKey: "editor.field.icon",
      control: "select",
      options: [
        { value: "book", labelKey: "editor.option.icon.book" },
        { value: "paper", labelKey: "editor.option.icon.paper" },
      ],
    },
    { path: "/label", labelKey: "editor.field.label", control: "text" },
  ],
};

const knowledgeCardSample = {
  title: "Concept",
  concepts: [{ id: "c1", label: "C1", description: "Description" }],
  relations: [],
};

const knowledgeCardEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.knowledge.title",
  defaults: { ...knowledgeCardSample, mode: "full" },
  presets: [
    { id: "knowledge-card.full", labelKey: "editor.preset.knowledge.full", props: { ...knowledgeCardSample, mode: "full" } },
    { id: "knowledge-card.compact", labelKey: "editor.preset.knowledge.compact", props: { ...knowledgeCardSample, mode: "compact" } },
    { id: "knowledge-card.diagram", labelKey: "editor.preset.knowledge.diagram", props: { ...knowledgeCardSample, mode: "diagram" } },
    { id: "knowledge-card.concept", labelKey: "editor.preset.knowledge.concept", props: { ...knowledgeCardSample, mode: "concept" } },
    { id: "knowledge-card.focus", labelKey: "editor.preset.knowledge.focus", props: { ...knowledgeCardSample, mode: "focus" } },
  ],
  fields: [
    { path: "/title", labelKey: "editor.field.title", control: "text" },
    {
      path: "/mode",
      labelKey: "editor.field.mode",
      control: "select",
      options: [
        { value: "full", labelKey: "editor.option.mode.full" },
        { value: "compact", labelKey: "editor.option.mode.compact" },
        { value: "diagram", labelKey: "editor.option.mode.diagram" },
        { value: "concept", labelKey: "editor.option.mode.concept" },
        { value: "focus", labelKey: "editor.option.mode.focus" },
      ],
    },
    {
      path: "/concepts",
      labelKey: "editor.field.concepts",
      control: "list",
      fields: [
        { path: "/id", labelKey: "editor.field.id", control: "text", required: true },
        { path: "/label", labelKey: "editor.field.name", control: "text" },
        { path: "/description", labelKey: "editor.field.description", control: "multiline" },
      ],
    },
    {
      path: "/relations",
      labelKey: "editor.field.relations",
      control: "list",
      fields: [
        { path: "/id", labelKey: "editor.field.id", control: "text", required: true },
        { path: "/kind", labelKey: "editor.field.kind", control: "text", advanced: true },
        { path: "/fromRef", labelKey: "editor.field.fromRef", control: "text" },
        { path: "/toRef", labelKey: "editor.field.toRef", control: "text" },
      ],
    },
    { path: "/relationLabels", labelKey: "editor.field.relationLabels", control: "object", advanced: true },
  ],
};

const CARD_WIDTH = 720;
const PADDING = 28;
const INNER_WIDTH = CARD_WIDTH - PADDING * 2;
const SECTION_GAP = 18;
const ITEM_GAP = 12;
const TITLE_TOKEN = "text.title";
const BODY_TOKEN = "text.body";
const TITLE_SIZE = TEXT_TOKEN_SIZE[TITLE_TOKEN]!;
const BODY_SIZE = TEXT_TOKEN_SIZE[BODY_TOKEN]!;
const TITLE_LINE = Math.round(TITLE_SIZE * LINE_HEIGHT_RATIO);
const BODY_LINE = Math.round(BODY_SIZE * LINE_HEIGHT_RATIO);
const MAX_DIAGRAM_SCALE = 1.6;
const SMALL_DIAGRAM_SCALE = 2.2;
/** diagram 模式卡片的最小宽度：图再窄也留出卡片感，不缩成一条。 */
const DIAGRAM_CARD_MIN_WIDTH = 560;
const PROGRESS_H = 26;
const PROGRESS_W = 110;
const PROGRESS_SIZE = TEXT_TOKEN_SIZE["text.label"]!;

const diagramRecipe = relationDiagramRecipe({ type: "knowledge-card.diagram" });

interface CardLine {
  text: string;
  y: number;
  style: TextStyle;
  colorToken: string;
  /** focus 模式的同一定义组（`def-<conceptId>`）；同组只显示一个。 */
  groupId?: string;
}

interface CardLayout {
  width: number;
  height: number;
  /** 内容（标题 / 关系图 / 条目）整体缩放：给定盒子放不下时缩小，并按缩小后的宽度重新折行。 */
  contentScale: number;
  lines: CardLine[];
  diagram?: { spec: DiagramSpec; x: number; y: number; scale: number };
  progress?: { total: number; x: number; y: number };
}

/** 内容缩小的步长与下限（再小就看不清）。 */
const SHRINK_STEP = 0.92;
const MIN_CONTENT_SCALE = 0.4;

/** 卡片里的关系图（概念卡模式不画图）。 */
function cardDiagramSpec(p: KnowledgeCardProps): DiagramSpec | undefined {
  const relations = p.relations ?? [];
  if (relations.length === 0) return undefined;
  const concepts = p.concepts ?? [];
  const degree = new Map<string, number>();
  for (const relation of relations) {
    if (!relation.fromRef || !relation.toRef) continue;
    degree.set(relation.fromRef, (degree.get(relation.fromRef) ?? 0) + 1);
    degree.set(relation.toRef, (degree.get(relation.toRef) ?? 0) + 1);
  }
  const hub = Math.max(0, ...degree.values());
  const connected = degree.size;
  return buildRelationDiagram(
    { entities: concepts, relations },
    {
      ...(p.relationLabels ? { relationLabels: p.relationLabels } : {}),
      // 小图且是中心辐射时竖向分层：中心在上、叶子横排，卡片铺宽；链式和大图仍横向分层。
      direction: connected <= 5 && hub >= 3 ? "vertical" : "horizontal",
    }
  );
}

/** 内容排版（坐标相对内容区左上角）：在给定内宽内排标题、关系图与条目，返回各行与内容高度。 */
function layoutContent(p: KnowledgeCardProps, innerWidth: number): { height: number; lines: CardLine[]; diagram?: CardLayout["diagram"] } {
  const mode = p.mode ?? "full";
  const concepts = p.concepts ?? [];
  const spec = cardDiagramSpec(p);
  const focused = p.focus ? concepts.filter((concept) => concept.id === p.focus) : [];
  const selected = mode === "full" ? concepts : mode === "concept" ? (focused.length > 0 ? focused : concepts) : [];
  const items = selected.map((concept) => ({ term: concept.label ?? concept.id, definition: concept.description }));
  const lines: CardLine[] = [];
  const progress = (p.progress ?? 0) > 1 ? { total: p.progress!, x: innerWidth - PROGRESS_W, y: 0 } : undefined;
  let y = progress ? PROGRESS_H : 0;
  if (p.title && (mode === "full" || mode === "compact" || mode === "focus")) {
    lines.push({ text: p.title, y, style: { token: TITLE_TOKEN, weight: "bold" }, colorToken: "accent.primary" });
    y += TITLE_LINE + SECTION_GAP;
  }
  let diagram: CardLayout["diagram"];
  if (spec) {
    const size = diagramRecipe.measure?.(spec);
    if (size && size.width > 0 && size.height > 0) {
      const maxScale = mode === "diagram" ? ((p.concepts?.length ?? 0) <= 3 ? SMALL_DIAGRAM_SCALE : MAX_DIAGRAM_SCALE) : 1;
      const scale = Math.min(maxScale, innerWidth / size.width);
      diagram = { spec, x: (innerWidth - size.width * scale) / 2, y, scale };
      y += size.height * scale + SECTION_GAP;
    }
  }
  if (mode === "focus") {
    // 所有定义都排在同一位置，由 composition 按拍显示一个；高度取最高的一组，切换不跳。
    const start = y;
    let maxHeight = 0;
    for (const concept of concepts) {
      const groupId = `def-${concept.id}`;
      let groupY = start;
      const term = concept.label ?? concept.id;
      lines.push({ text: term, y: groupY, style: { token: BODY_TOKEN, weight: "bold" }, colorToken: "text.primary", groupId });
      groupY += BODY_LINE;
      if (concept.description) {
        for (const line of breakLines(concept.description, { fontSize: BODY_SIZE, maxWidth: innerWidth })) {
          lines.push({ text: line.text, y: groupY, style: { token: BODY_TOKEN }, colorToken: "text.secondary", groupId });
          groupY += BODY_LINE;
        }
      }
      maxHeight = Math.max(maxHeight, groupY - start);
    }
    y = start + maxHeight + (concepts.length > 0 ? SECTION_GAP : 0);
  } else {
    items.forEach((item, index) => {
      if (index > 0) y += ITEM_GAP;
      lines.push({ text: item.term, y, style: { token: BODY_TOKEN, weight: "bold" }, colorToken: "text.primary" });
      y += BODY_LINE;
      if (item.definition) {
        for (const line of breakLines(item.definition, { fontSize: BODY_SIZE, maxWidth: innerWidth })) {
          lines.push({ text: line.text, y, style: { token: BODY_TOKEN }, colorToken: "text.secondary" });
          y += BODY_LINE;
        }
      }
    });
  }
  // 紧凑模式：概念只列名称（定义在讲解时已讲过），一两行就放得下。
  if (mode === "compact" && concepts.length > 0) {
    const names = concepts.map((concept) => concept.label ?? concept.id).join("  ·  ");
    for (const line of breakLines(names, { fontSize: BODY_SIZE, maxWidth: innerWidth })) {
      lines.push({ text: line.text, y, style: { token: BODY_TOKEN, weight: "bold" }, colorToken: "text.primary" });
      y += BODY_LINE;
    }
    return { height: y, lines, ...(diagram ? { diagram } : {}), ...(progress ? { progress } : {}) };
  }
  // 最后一段是标题 / 关系图时，去掉它后面多留的段间距。
  const trailingGap = items.length === 0 && (lines.length > 0 || diagram) ? SECTION_GAP : 0;
  return { height: y - trailingGap, lines, ...(diagram ? { diagram } : {}), ...(progress ? { progress } : {}) };
}

/**
 * 卡片排版：没有给定盒子时按固定宽度、内容自然高度；
 * 给定盒子时卡片恰好占满盒子，内容放不下就整体缩小（同时按缩小后的宽度重新折行），直到放得下或到下限。
 */
/** diagram 模式：卡片宽度跟关系图走（最多铺满可用宽度），避免宽白板中间缩着一张小图。 */
function diagramCardWidth(p: KnowledgeCardProps, maxWidth?: number): number | undefined {
  if (p.mode !== "diagram") return undefined;
  const spec = cardDiagramSpec(p);
  const size = spec ? diagramRecipe.measure?.(spec) : undefined;
  const maxScale = (p.concepts?.length ?? 0) <= 3 ? SMALL_DIAGRAM_SCALE : MAX_DIAGRAM_SCALE;
  const natural = size && size.width > 0 ? Math.ceil(size.width * maxScale) + PADDING * 2 : CARD_WIDTH;
  return maxWidth !== undefined
    ? Math.min(Math.max(DIAGRAM_CARD_MIN_WIDTH, natural), Math.max(CARD_WIDTH, maxWidth))
    : Math.max(DIAGRAM_CARD_MIN_WIDTH, natural);
}

function layoutCard(p: KnowledgeCardProps, box?: { width: number; height: number }, maxWidth?: number): CardLayout {
  if (!box) {
    // concept / focus 随版式给的宽度铺开；diagram 跟图走；其余固定宽度。
    const width =
      diagramCardWidth(p, maxWidth) ??
      ((p.mode === "concept" || p.mode === "focus") && maxWidth !== undefined ? Math.max(CARD_WIDTH, maxWidth) : CARD_WIDTH);
    const { height, ...content } = layoutContent(p, width - PADDING * 2);
    return { ...content, width, height: Math.round(height + PADDING * 2), contentScale: 1 };
  }
  const innerWidth = Math.max(0, box.width - PADDING * 2);
  const innerHeight = Math.max(0, box.height - PADDING * 2);
  let scale = 1;
  let content = layoutContent(p, innerWidth);
  while (content.height * scale > innerHeight && scale * SHRINK_STEP >= MIN_CONTENT_SCALE) {
    scale *= SHRINK_STEP;
    content = layoutContent(p, innerWidth / scale);
  }
  const { height: _contentHeight, ...rest } = content;
  return { ...rest, width: box.width, height: box.height, contentScale: scale };
}

export function knowledgeCardRecipe(type = "knowledge-card"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: knowledgeCardPropsSchema,
    editor: knowledgeCardEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.text",
    rendererCapabilities: ["renderer.web", "rect", "text", "group", "transform", "path", "ellipse", "clip", "stroke.dash"],
    semanticCategory: "reference",
    implements: ["visual.reference"],

    measure(props, ctx) {
      const layout = layoutCard(props as KnowledgeCardProps, ctx?.box, ctx?.maxWidth);
      return { width: layout.width, height: layout.height };
    },

    // 对外转发关系图的部件（概念 / 关系，按事实命名），宿主可按部件出现、强调。
    parts(props) {
      const p = props as KnowledgeCardProps;
      const spec = cardDiagramSpec(p);
      const parts = spec ? [...(diagramRecipe.parts?.(spec) ?? [])] : [];
      if ((p.mode ?? "full") === "focus") {
        for (const concept of p.concepts ?? []) parts.push({ name: `def-${concept.id}`, enter: "fade" });
      }
      if ((p.progress ?? 0) > 1) {
        for (let index = 1; index <= p.progress!; index++) parts.push({ name: `progress-${index}`, enter: "fade" });
      }
      return parts;
    },

    expand(props, ctx) {
      const p = props as KnowledgeCardProps;
      const layout = layoutCard(p, ctx.box, ctx.maxWidth);
      const content: KernelNode[] = [];
      if (layout.diagram) {
        const { spec, x, y, scale } = layout.diagram;
        // 部件名原样对外（与 parts() 声明一致），其余内部 id 加前缀避免与卡片自身冲突。
        const partNames = new Set((spec.parts ?? []).map((part) => part.name));
        content.push({
          kind: "transform",
          matrix: { a: scale, b: 0, c: 0, d: scale, e: x, f: y },
          child: diagramRecipe.expand(spec, { ...ctx, ref: (localId, part) => ctx.ref(partNames.has(localId) ? localId : `diagram-${localId}`, part) }),
        });
      }
      const lineNode = (line: CardLine): KernelNode => ({
        kind: "transform",
        matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: line.y },
        child: { kind: "leaf", shape: { kind: "text", runs: [{ text: line.text }], style: line.style }, paint: [{ kind: "fill", token: line.colorToken }] },
      });
      const groups = new Map<string, CardLine[]>();
      for (const line of layout.lines) {
        if (line.groupId) groups.set(line.groupId, [...(groups.get(line.groupId) ?? []), line]);
        else content.push(lineNode(line));
      }
      for (const [id, groupLines] of groups) {
        content.push({ kind: "group", id: ctx.ref(id), children: groupLines.map(lineNode) });
      }
      if (layout.progress) {
        const { total, x, y } = layout.progress;
        for (let index = 1; index <= total; index++) {
          const label = `${p.progressLabel ? `${p.progressLabel} ` : ""}${index} / ${total}`;
          content.push({
            kind: "group",
            id: ctx.ref(`progress-${index}`),
            children: [
              {
                kind: "transform",
                matrix: { a: 1, b: 0, c: 0, d: 1, e: x - 16, f: y + 6 },
                child: { kind: "leaf", shape: { kind: "ellipse", size: { width: 10, height: 10 } }, paint: [{ kind: "fill", token: "accent.primary" }] },
              },
              {
                kind: "transform",
                matrix: { a: 1, b: 0, c: 0, d: 1, e: x, f: y },
                child: {
                  kind: "leaf",
                  shape: { kind: "text", runs: [{ text: label }], style: { token: "text.small", weight: "bold", fontSize: PROGRESS_SIZE } },
                  paint: [{ kind: "fill", token: "text.secondary" }],
                },
              },
            ],
          });
        }
      }
      const s = layout.contentScale;
      return {
        kind: "group",
        id: ctx.ref("root"),
        children: [
          {
            kind: "leaf",
            shape: { kind: "rect", size: { width: layout.width, height: layout.height }, corner: 16 },
            paint: [
              { kind: "fill", token: "fill.surface" },
              { kind: "stroke", token: "line.primary" },
              { kind: "shadow", token: "shadow.card" },
            ],
          },
          { kind: "transform", matrix: { a: s, b: 0, c: 0, d: s, e: PADDING, f: PADDING }, child: { kind: "group", children: content } },
        ],
      };
    },
  });
}

/**
 * 入口按钮（implements visual.entry）：圆形图标按钮，供界面层放在屏幕角落。
 * label 是入口名称（悬停提示 / 无障碍），画面只画图标。
 */
export interface EntryProps {
  icon?: EntryIcon;
  label?: string;
}

/** 内置图标（路径画在 ICON_SIZE 见方的格子里）。 */
export type EntryIcon = "book" | "paper";

/** 图标格：命中区下限 66 视口 px ÷ 界面层缩放 1.8 ≈ 37（见 design-rules 的 HIT_AREA_MIN）。 */
const ICON_SIZE = 37;
const ICON_PATHS: Record<EntryIcon, string> = {
  // 翻开的书：左右两页 + 中缝。
  book: "M7 11 Q11.5 9 16 11 V23 Q11.5 21 7 23 Z M16 11 Q20.5 9 25 11 V23 Q20.5 21 16 23 Z",
  // 一页纸（题目）：纸面 + 三行字。
  paper: "M10 7 H22 V25 H10 Z M13 12 H19 M13 16 H19 M13 20 H17",
};

export function entryRecipe(type = "entry"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: entryPropsSchema,
    editor: entryEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.none",
    rendererCapabilities: ["renderer.web", "ellipse", "path", "group"],
    semanticCategory: "entry",
    implements: ["visual.entry"],

    measure() {
      return { width: ICON_SIZE, height: ICON_SIZE };
    },

    expand(props, ctx) {
      const icon = (props as EntryProps).icon ?? "book";
      return {
        kind: "group",
        id: ctx.ref("root"),
        children: [
          {
            kind: "leaf",
            shape: { kind: "ellipse", size: { width: ICON_SIZE, height: ICON_SIZE } },
            paint: [
              { kind: "fill", token: "fill.surface" },
              { kind: "stroke", token: "accent.primary" },
            ],
          },
          { kind: "leaf", shape: { kind: "path", d: ICON_PATHS[icon] }, paint: [{ kind: "stroke", token: "accent.primary", width: 2 }] },
        ],
      };
    },
  });
}
