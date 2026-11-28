import type { BeatPlan, ComponentSnapshot, ContentModel, DirectionPlan, SceneDocument } from "@aniany/contracts";
import { factPartOf } from "@aniany/contracts";
import { boardBlocks } from "./composition-board";
import type { DocumentNode } from "./composition-content";

/**
 * composition 的「参考内容」模块：知识点与原题的讲解节点、以及讲完后的回看入口（界面层）。
 * 卡片输入是事实（标题、相关概念与定义、概念间关系），怎么画由卡片组件决定。
 */

type UiNodes = NonNullable<SceneDocument["ui"]>["nodes"];
type UiInteractions = NonNullable<NonNullable<SceneDocument["ui"]>["interactions"]>;
type ScenePlan = DirectionPlan["scenes"][number];
type PartChange = NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>[number];

type Lexicon = DirectionPlan["lexicon"];

/**
 * 参考内容涉及的事实：步骤引用的概念间关系，以及这些关系两端的概念名；
 * 定义不放进画面事实（旁白已经讲），有关系且导演给了关系词表时原样带上（relationLabels）。
 */
function referenceFacts(
  beat: BeatPlan,
  contentModel: ContentModel,
  lexicon?: Lexicon,
  withDefinitions = false
): { concepts: ContentModel["entities"]; relations: ContentModel["relations"]; relationLabels?: Record<string, string> } {
  const step = contentModel.steps?.find((s) => s.id === beat.contentStepRef);
  const refs = new Set(step?.relationRefs ?? []);
  const relations = contentModel.relations.filter((r) => refs.has(r.id) && r.fromRef && r.toRef);
  const linked = new Set(relations.flatMap((r) => [r.fromRef!, r.toRef!]));
  const entities = contentModel.entities.filter((e) => linked.size === 0 || linked.has(e.id));
  const concepts = withDefinitions
    ? entities
    : entities.map(({ id, label, ...rest }) => ({ id, ...(label ? { label } : {}), ...(rest.kind ? { kind: rest.kind } : {}) }));
  const labels = lexicon?.relationKinds;
  return { concepts, relations, ...(relations.length > 0 && labels ? { relationLabels: { ...labels } } : {}) };
}

/**
 * 知识点一幕：关系图放在常驻区（region=board，整幕不动），概念名作为结构参考；
 * 定义交给旁白，关系图按强调概念聚焦，避免逐条念定义。
 * 缺少 visual.reference 组件时返回 undefined。
 */
export function referenceSceneNodes(
  scenePlan: ScenePlan,
  contentModel: ContentModel,
  components: ComponentSnapshot,
  notes: string[],
  lexicon?: Lexicon
): { board?: DocumentNode; partChanges: Map<string, PartChange[]>; spotlight: Map<string, string[]>; progress: Map<string, string>; parts: string[] } | undefined {
  const first = scenePlan.beats.find((beat) => beat.visual.reference);
  if (!first) return undefined;
  const card = components.components.find((c) => c.implements.includes("visual.reference"));
  if (!card) {
    notes.push("没有实现 visual.reference 的组件，知识点按普通画面呈现");
    return undefined;
  }
  notes.push(`visual.reference → ${card.type}`);
  const facts = referenceFacts(first, contentModel, lexicon);
  const id = `reference-${scenePlan.id}`;
  const referenceBeats = scenePlan.beats.filter((beat) => beat.visual.reference);
  const progressParts = referenceBeats.length > 1 ? referenceBeats.map((_, index) => `progress-${index + 1}`) : [];
  const board: DocumentNode = {
    id,
    beatId: first.id,
    componentType: card.type,
    props: { ...facts, mode: "diagram", ...(progressParts.length > 0 ? { progress: progressParts.length, progressLabel: "概念" } : {}) },
    layoutIntent: { region: "board" },
  };
  // 关系图与概念名常驻；关系边按讲解到的概念逐条出现，当前概念及邻居由聚光灯聚焦，没有强调概念时整图保持可见。
  const partChanges = new Map<string, PartChange[]>();
  const entityParts = new Map((facts.concepts ?? []).map((entity) => [factPartOf("entity", entity.id), entity] as const));
  const relationParts = new Map(facts.relations.map((relation) => [factPartOf("relation", relation.id), relation] as const));
  const shownEntities = new Set<string>();
  const shownRelations = new Set<string>();
  /** 当前概念及其相邻概念、关联边；其余部件压暗，避免整张图只剩一个进度点。 */
  const focusParts = (conceptId: string): string[] => {
    const entity = factPartOf("entity", conceptId);
    if (!entityParts.has(entity)) return [];
    const focus = new Set<string>([entity]);
    for (const [part, relation] of relationParts) {
      if (relation.fromRef !== conceptId && relation.toRef !== conceptId) continue;
      focus.add(part);
      const other = relation.fromRef === conceptId ? relation.toRef : relation.fromRef;
      if (other && entityParts.has(factPartOf("entity", other))) focus.add(factPartOf("entity", other));
    }
    return [...focus];
  };
  const allParts = (): string[] => [...entityParts.keys(), ...relationParts.keys()];
  const firstReference = first;
  const lastReference = [...scenePlan.beats].reverse().find((beat) => beat.visual.reference);
  const named = [...entityParts].filter(([, entity]) => entity.label && firstReference.narration.text.includes(entity.label));
  const initialShown = named.length > 0 ? named : [...entityParts].slice(0, 3);
  const spotlight = new Map<string, string[]>();
  const progress = new Map<string, string>();
  for (const beat of scenePlan.beats) {
    if (!beat.visual.reference) continue;
    const progressIndex = referenceBeats.indexOf(beat) + 1;
    const changes: PartChange[] = [];
    if (beat.id === firstReference.id) {
      for (const part of [...entityParts.keys(), ...relationParts.keys()]) {
        changes.push({ part: `${id}#${part}`, action: "hide", sentence: 0, group: 0 });
      }
      // 首拍只亮出旁白点名的概念；其余节点在后面的 beat 或末拍再出现。
      for (const [part] of initialShown) {
        shownEntities.add(part);
        changes.push({ part: `${id}#${part}`, action: "show", sentence: 0, group: 0 });
      }
      for (const part of progressParts) changes.push({ part: `${id}#${part}`, action: "hide", sentence: 0, group: 0 });
    }
    if (progressParts.length > 0) {
      if (progressIndex > 1) changes.push({ part: `${id}#${progressParts[progressIndex - 2]}`, action: "hide", sentence: 0, group: 0 });
      changes.push({ part: `${id}#${progressParts[progressIndex - 1]}`, action: "show", sentence: 0, group: 0 });
      progress.set(beat.id, `${id}#progress-${progressIndex}`);
    }
    const conceptId = beat.visual.emphasisRefs[0];
    if (conceptId) {
      const part = factPartOf("entity", conceptId);
      if (entityParts.has(part) && !shownEntities.has(part)) {
        shownEntities.add(part);
        changes.push({ part: `${id}#${part}`, action: "show", sentence: 0, group: 0 });
      }
    }
    const lastBeat = beat.id === lastReference?.id;
    if (lastBeat) {
      for (const part of entityParts.keys()) {
        if (shownEntities.has(part)) continue;
        shownEntities.add(part);
        changes.push({ part: `${id}#${part}`, action: "show", sentence: 0, group: 0 });
      }
    }
    const focusConcept = conceptId ?? (beat.id === firstReference.id ? initialShown[0]?.[1].id : undefined);
    const conceptFocus = focusConcept ? focusParts(focusConcept) : [];
    const focus = conceptFocus.length > 0 ? conceptFocus : allParts();
    if (focus.length > 0) spotlight.set(beat.id, focus.map((part) => `${id}#${part}`));
    // 关系等两端都可见再出现；首拍先连起点名的概念，当前概念相关的关系随该拍补上，其余在末拍补齐。
    const firstBeat = beat.id === firstReference.id;
    for (const [part, relation] of relationParts) {
      if (shownRelations.has(part)) continue;
      const from = factPartOf("entity", relation.fromRef!);
      const to = factPartOf("entity", relation.toRef!);
      if (!shownEntities.has(from) || !shownEntities.has(to)) continue;
      if (!firstBeat && beat.id !== lastReference?.id && relation.fromRef !== conceptId && relation.toRef !== conceptId) continue;
      shownRelations.add(part);
      changes.push({ part: `${id}#${part}`, action: "show", sentence: 0, group: 0 });
    }
    if (changes.length > 0) partChanges.set(beat.id, changes);
  }
  return { board, partChanges, spotlight, progress, parts: [...entityParts.keys(), ...relationParts.keys(), ...progressParts] };
}

/** 回看入口的公共形态：卡片按需出现（只在点按时展开），入口从 appearAt 起出现在左上角。 */
function reviewUi(
  beat: BeatPlan,
  appearAt: string,
  card: { id: string; type: string; props: Record<string, unknown> },
  entry: { type: string; icon: string }
): { nodes: UiNodes; interactions: UiInteractions } | undefined {
  const entryId = `entry-${beat.id}`;
  const interactions = tapReveals(beat, entryId, card.id);
  if (interactions.length === 0) return undefined;
  return {
    nodes: [
      { id: card.id, beatId: appearAt, componentType: card.type, props: card.props, layoutIntent: { uiSlot: "overlay", appear: "on-demand" } },
      // 入口只画图标；名称保留给悬停提示 / 无障碍。
      { id: entryId, beatId: appearAt, componentType: entry.type, props: { icon: entry.icon, label: beat.heading ?? "" }, layoutIntent: { uiSlot: "top-left" } },
    ],
    interactions,
  };
}

/** 知识点的回看：紧凑卡片（标题 + 关系图 + 概念名，定义在讲解时已讲过）+ 书本入口。 */
export function referenceReviewUi(
  beat: BeatPlan,
  appearAt: string,
  contentModel: ContentModel,
  components: ComponentSnapshot,
  notes: string[],
  lexicon?: Lexicon
): { nodes: UiNodes; interactions: UiInteractions } | undefined {
  const card = components.components.find((c) => c.implements.includes("visual.reference"));
  const entry = components.components.find((c) => c.implements.includes("visual.entry"));
  if (!card || !entry) {
    notes.push("没有实现 visual.reference / visual.entry 的组件，知识点不提供回看入口");
    return undefined;
  }
  const props = { ...(beat.heading ? { title: beat.heading } : {}), ...referenceFacts(beat, contentModel, lexicon, true), mode: "full" };
  return reviewUi(beat, appearAt, { id: `reference-${beat.id}`, type: card.type, props }, { type: entry.type, icon: "book" });
}

/** beat 的「点按回看」意图 → 界面层交互（点入口展开卡片）。 */
function tapReveals(beat: BeatPlan, entryId: string, cardId: string): UiInteractions {
  return beat.interactionIntents
    .filter((intent) => intent.purpose === "reveal" && intent.learnerAction === "tap")
    .map((intent) => ({ id: intent.id, kind: "reveal" as const, trigger: entryId, targets: [cardId] }));
}

/**
 * 讲解材料（原题）的回看 → 界面层：带底板的原题卡片（按需出现）+ 题目图标入口。
 * 原题在本幕由题板呈现，入口从 appearAt（题板离开画面后的第一个 beat）出现。
 * 没有回看意图、缺少 visual.board / visual.entry 组件或没有讲解材料时返回 undefined。
 */
export function materialReviewUi(
  beat: BeatPlan,
  appearAt: string,
  contentModel: ContentModel,
  components: ComponentSnapshot,
  notes: string[]
): { nodes: UiNodes; interactions: UiInteractions } | undefined {
  const material = contentModel.material ?? [];
  if (material.length === 0 || tapReveals(beat, "", "").length === 0) return undefined;
  const board = components.components.find((c) => c.implements.includes("visual.board"));
  const entry = components.components.find((c) => c.implements.includes("visual.entry"));
  if (!board || !entry) {
    notes.push("没有实现 visual.board / visual.entry 的组件，原题不提供回看入口");
    return undefined;
  }
  notes.push(`原题回看：visual.board → ${board.type}（按需浮层），visual.entry → ${entry.type}`);
  return reviewUi(beat, appearAt, { id: `material-${beat.id}`, type: board.type, props: { blocks: boardBlocks(material), panel: true } }, { type: entry.type, icon: "paper" });
}
