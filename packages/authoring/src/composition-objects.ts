import type { BeatPlan, ContentModel, EntityRef, ObjectItem, ObjectRelation, ObjectScene, Step } from "@aniany/contracts";
import { STEP_LABEL_MIN, stepLabel } from "./step-labels";

/** 确定性物体 / 卡片场景：显式引用 → 文本提及 → procedural 步骤名；凑不出语义时退回调用方。 */

const MAX_ENTITY_ITEMS = 4;
const MAX_STEP_ITEMS = 6;

/** 按文本首次出现排序，避免实体表顺序覆盖讲解顺序。 */
function mentionedIds(text: string, entities: EntityRef[]): string[] {
  if (!text) return [];
  return entities
    .filter((entity) => (entity.label?.length ?? 0) >= STEP_LABEL_MIN && text.includes(entity.label!))
    .sort((a, b) => text.indexOf(a.label!) - text.indexOf(b.label!))
    .map((entity) => entity.id);
}

function sceneOf(beat: BeatPlan, items: ObjectItem[], relations: ObjectRelation[] = []): ObjectScene {
  return {
    schemaVersion: "object-scene/1",
    id: `objects-${beat.id}`,
    beatRef: beat.id,
    ...(beat.heading ? { title: beat.heading } : {}),
    layout: items.length <= 3 ? "row" : "column",
    items,
    ...(relations.length > 0 ? { relations } : {}),
  };
}

/** 以当前拍为中心的步骤窗口：长流程不把全部步骤塞进一张卡。 */
function stepWindow(steps: Array<{ step: Step; label: string }>, currentRef: string): Array<{ step: Step; label: string }> {
  if (steps.length <= MAX_STEP_ITEMS) return steps;
  const found = steps.findIndex(({ step }) => step.id === currentRef);
  const center = found >= 0 ? found : 0;
  const start = Math.max(0, Math.min(center - Math.floor(MAX_STEP_ITEMS / 2), steps.length - MAX_STEP_ITEMS));
  return steps.slice(start, start + MAX_STEP_ITEMS);
}

export function buildObjectScene(beat: BeatPlan, contentModel: ContentModel): ObjectScene | undefined {
  const step = contentModel.steps?.find((candidate) => candidate.id === beat.contentStepRef);
  const ids = new Set<string>([...beat.semanticRefs, ...beat.visual.emphasisRefs]);
  const explicit = contentModel.entities.filter((entity) => ids.has(entity.id) && entity.label);
  // 显式引用不足两个时才看文本：旁白、步骤描述里明确出现实体名，比实体表顺序更接近这一拍在讲什么。
  const mentioned =
    explicit.length < 2
      ? mentionedIds([beat.narration.text, step?.title, step?.description].filter(Boolean).join("\n"), contentModel.entities)
          .filter((id) => !ids.has(id))
          .slice(0, MAX_ENTITY_ITEMS - explicit.length)
      : [];
  for (const id of mentioned) ids.add(id);
  // 关系只在两端都在这张卡里时画；只提到一端就把整条关系链拉进来会挤满无关实体。
  const relations = contentModel.relations.filter((relation) => {
    if (!relation.fromRef || !relation.toRef) return false;
    if (step?.relationRefs?.includes(relation.id)) return true;
    return ids.has(relation.fromRef) && ids.has(relation.toRef);
  });
  for (const relation of relations) {
    if (relation.fromRef) ids.add(relation.fromRef);
    if (relation.toRef) ids.add(relation.toRef);
  }
  const entities = contentModel.entities.filter((entity) => ids.has(entity.id) && entity.label);

  if (entities.length >= 2) {
    const emphasized = new Set(beat.visual.emphasisRefs);
    const items: ObjectItem[] = entities.slice(0, Math.max(MAX_ENTITY_ITEMS, explicit.length)).map((entity) => ({
      id: entity.id,
      kind: entity.description ? "card" : "object",
      label: entity.label!,
      ...(entity.description ? { detail: entity.description } : {}),
      ...(emphasized.has(entity.id) ? { tone: "primary" as const } : {}),
    }));
    const itemIds = new Set(items.map((item) => item.id));
    const links: ObjectRelation[] = relations.flatMap((relation) => {
      if (!relation.fromRef || !relation.toRef || !itemIds.has(relation.fromRef) || !itemIds.has(relation.toRef)) return [];
      return [{ id: relation.id, from: relation.fromRef, to: relation.toRef, kind: "arrow" as const }];
    });
    return sceneOf(beat, items, links);
  }

  // procedural：没有实体时，用步骤自身的短名当卡片；当前拍高亮，画面跟着讲解推进。
  if (contentModel.kind !== "procedural") return undefined;
  const labeled = (contentModel.steps ?? []).flatMap((candidate) => {
    if (candidate.formula || candidate.kind === "knowledge" || candidate.kind === "given" || candidate.kind === "conclusion") return [];
    const label = stepLabel(candidate);
    return label ? [{ step: candidate, label }] : [];
  });
  if (labeled.length < 2) return undefined;
  const items: ObjectItem[] = stepWindow(labeled, beat.contentStepRef).map(({ step: candidate, label }) => ({
    id: candidate.id,
    kind: "object",
    label,
    ...(candidate.id === beat.contentStepRef ? { tone: "primary" as const } : {}),
  }));
  return sceneOf(beat, items);
}
