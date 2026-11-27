import type { AnnotationIntent, ComponentSnapshot, ContentModel, DirectionPlan, SceneDocument } from "@aniany/contracts";

/**
 * composition 的「题板」模块：讲解材料 → 题板节点、标注意图 → 依附标注、选项勾叉、复盘回顾的强调。
 */

type ScenePlan = DirectionPlan["scenes"][number];
type DocumentNode = SceneDocument["scenes"][number]["nodes"][number];

/** 题板上锚点子部件的名称：由锚点区间决定（同一处的多个标注共用一个子部件）。 */
export function anchorPartId(anchor: AnnotationIntent["anchor"]): string {
  return `${anchor.spanId}@${anchor.start}-${anchor.end}`;
}

type MaterialBlock = NonNullable<ContentModel["material"]>[number];

/** 题板上块的前缀：选项前加「A. 」标签。 */
function prefixOf(block: MaterialBlock): string {
  return block.kind === "option" && block.label ? `${block.label}. ` : "";
}

/** 讲解材料 → 题板的块（选项带标签前缀）；幕内题板与界面层原题卡片共用。 */
export function boardBlocks(material: MaterialBlock[]): Array<{ id: string; text: string }> {
  return material.map((block) => ({ id: block.id, text: `${prefixOf(block)}${block.text}` }));
}

/**
 * 标注意图 → 题板子部件（块内区间，已计入标签前缀）。题板的 marks 与标注节点的 attach 都由这里得出。
 * 答案（answer）圈选项标签（如「B」），其余标在锚点区间上。锚点不在材料里时返回 undefined。
 */
function markPartOf(intent: AnnotationIntent, material: MaterialBlock[]): BoardPart | undefined {
  const block = material.find((b) => b.id === intent.anchor.spanId);
  if (!block) return undefined;
  if (intent.meaning === "answer") {
    const label = labelPartOf(block);
    if (label) return label;
  }
  const offset = prefixOf(block).length;
  return { id: anchorPartId(intent.anchor), block: block.id, start: intent.anchor.start + offset, end: intent.anchor.end + offset };
}

type BoardPart = { id: string; block: string; start: number; end: number };

/** 选项标签（如「B」）的子部件；非选项或没有标签时 undefined。 */
function labelPartOf(block: MaterialBlock): BoardPart | undefined {
  return block.kind === "option" && block.label ? { id: `${block.id}@label`, block: block.id, start: 0, end: block.label.length } : undefined;
}

/** 选项的结论 → 标签旁的勾 / 叉（composition 的画法选择）。 */
const VERDICT_GLYPH: Partial<Record<AnnotationIntent["meaning"], { shape: "tick" | "cross"; colorToken: string }>> = {
  correct: { shape: "tick", colorToken: "accent.success" },
  error: { shape: "cross", colorToken: "accent.error" },
};

/** 本幕的勾 / 叉：每个选项取第一个正确 / 错误标注，随该标注所在 beat 出现。 */
function sceneGlyphs(
  scenePlan: ScenePlan,
  material: MaterialBlock[]
): Array<{ nodeId: string; beatId: string; part: BoardPart; style: { shape: "tick" | "cross"; colorToken: string } }> {
  const seen = new Set<string>();
  return sceneAnnotations(scenePlan).flatMap(({ beatId, index, intent }) => {
    const style = VERDICT_GLYPH[intent.meaning];
    const block = material.find((b) => b.id === intent.anchor.spanId);
    const part = block ? labelPartOf(block) : undefined;
    if (!style || !part || seen.has(part.block)) return [];
    seen.add(part.block);
    return [{ nodeId: `${markNodeId(beatId, index)}-glyph`, beatId, part, style }];
  });
}

/** 标注含义 → 画法与颜色（composition 的表达选择；direction 只给含义）。 */
const ANNOTATION_STYLE: Record<AnnotationIntent["meaning"], { shape: "box" | "underline" | "strike" | "wave" | "circle" | "marker"; colorToken: string }> = {
  // 判分：浅底块 + 标签旁的勾/叉；不用波浪线（密排中文里像拼写检查）。
  correct: { shape: "marker", colorToken: "accent.successSoft" },
  error: { shape: "marker", colorToken: "accent.errorSoft" },
  key: { shape: "underline", colorToken: "accent.highlight" },
  trap: { shape: "underline", colorToken: "accent.warn" },
  answer: { shape: "circle", colorToken: "accent.success" },
};

/** 本幕所有 beat 的标注意图（按出现顺序）。 */
function sceneAnnotations(scenePlan: ScenePlan): Array<{ beatId: string; index: number; intent: AnnotationIntent }> {
  return scenePlan.beats.flatMap((beat) => (beat.visual.annotations ?? []).map((intent, index) => ({ beatId: beat.id, index, intent })));
}

/**
 * 标注意图 → 依附在题板子部件上的标注节点（随所属 beat 出现；位置由 compile 按题板的 parts 决定）。
 * 没有实现 visual.annotation 的组件时不生成（记录选择说明），讲解照常。
 */
export function boardAnnotationNodes(
  scenePlan: ScenePlan,
  boardNodeId: string,
  material: MaterialBlock[],
  components: ComponentSnapshot,
  notes: string[]
): SceneDocument["scenes"][number]["nodes"] {
  const annotations = sceneAnnotations(scenePlan);
  if (annotations.length === 0) return [];
  const manifest = components.components.find((c) => c.implements.includes("visual.annotation"));
  if (!manifest) {
    notes.push("没有实现 visual.annotation 的组件，跳过标注");
    return [];
  }
  notes.push(`visual.annotation → ${manifest.type}`);
  const marks = annotations.map(({ beatId, index, intent }) => ({
    id: markNodeId(beatId, index),
    beatId,
    componentType: manifest.type,
    props: { ...ANNOTATION_STYLE[intent.meaning], meaning: intent.meaning },
    layoutIntent: { attach: { node: boardNodeId, part: markPartOf(intent, material)?.id ?? anchorPartId(intent.anchor) } },
  }));
  const glyphs = sceneGlyphs(scenePlan, material).map(({ nodeId, beatId, part, style }) => ({
    id: nodeId,
    beatId,
    componentType: manifest.type,
    props: { ...style },
    layoutIntent: { attach: { node: boardNodeId, part: part.id } },
  }));
  return [...marks, ...glyphs];
}

function markNodeId(beatId: string, index: number): string {
  return `mark-${beatId}-${index}`;
}

/**
 * 回顾锚点（revisit）→ 每个 beat 要强调的标注节点：此前 beat 里标在同一锚点上的标注（答案标注除外）。
 * 怎么强调由 compile 决定。
 */
export function revisitEmphasis(scenePlan: ScenePlan, markIds: ReadonlySet<string>): Map<string, string[]> {
  const result = new Map<string, string[]>();
  const earlier: Array<{ nodeId: string; partId: string }> = [];
  for (const beat of scenePlan.beats) {
    const wanted = new Set((beat.visual.revisit ?? []).map(anchorPartId));
    const ids = earlier.filter((mark) => wanted.has(mark.partId) && markIds.has(mark.nodeId)).map((mark) => mark.nodeId);
    if (ids.length > 0) result.set(beat.id, [...new Set(ids)]);
    (beat.visual.annotations ?? []).forEach((intent, index) => {
      if (intent.meaning !== "answer") earlier.push({ nodeId: markNodeId(beat.id, index), partId: anchorPartId(intent.anchor) });
    });
  }
  return result;
}

/**
 * 讲解材料 → 题板节点（region=board，绑定首个 beat，整幕常驻）。
 * 块 = 材料的题干 / 选项（选项前加「A. 」标签）；本幕标注意图的锚点换算成块内区间（子部件），供标注定位。
 * 没有实现 visual.board 的组件时不生成（记录选择说明），讲解照常。
 */
export function materialBoardNode(
  scenePlan: ScenePlan,
  contentModel: ContentModel,
  components: ComponentSnapshot,
  notes: string[]
): DocumentNode | undefined {
  const firstBeat = scenePlan.beats[0];
  const material = contentModel.material ?? [];
  if (!firstBeat || material.length === 0) return undefined;
  const manifest = components.components.find((c) => c.implements.includes("visual.board"));
  if (!manifest) {
    notes.push("没有实现 visual.board 的组件，跳过题板");
    return undefined;
  }
  const blocks = boardBlocks(material);
  const marks = new Map<string, BoardPart>();
  for (const { intent } of sceneAnnotations(scenePlan)) {
    const part = markPartOf(intent, material);
    if (part) marks.set(part.id, part);
  }
  for (const { part } of sceneGlyphs(scenePlan, material)) marks.set(part.id, part);
  notes.push(`visual.board → ${manifest.type}`);
  return {
    id: `board-${scenePlan.id}`,
    beatId: firstBeat.id,
    componentType: manifest.type,
    // 原题 / 材料用题板卡承载，避免正文直接散在页面底色上。
    props: { blocks, panel: true, ...(marks.size > 0 ? { marks: [...marks.values()] } : {}) },
    layoutIntent: { region: "board" },
  };
}
