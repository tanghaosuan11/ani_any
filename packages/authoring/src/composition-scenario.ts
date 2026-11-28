import { SCENARIO_PART_PREFIX as P, scenarioColumnPartOf, scenarioPartNames, scenarioPartOf, type DirectionPlan, type ScenarioCanvas, type ScenarioPanel, type ScenarioVisual, type SceneDocument } from "@aniany/contracts";

/** composition 的情景浮层模块：情景面板 → 浮层节点 + 子部件按句出现。 */

export function scenarioNodeId(beatId: string): string {
  return `scenario-${beatId}`;
}

/** 面板 → 浮层节点（region=overlay），只在步骤第一个 beat 弹出；批次按比例映射到旁白分句。 */
export function scenarioOverlays(
  scenePlan: DirectionPlan["scenes"][number],
  panelOf: ReadonlyMap<string, ScenarioPanel>,
  componentType: string,
  options: { progress?: boolean } = {},
  canvases: readonly ScenarioCanvas[] = []
): Array<{
  node: SceneDocument["scenes"][number]["nodes"][number];
  partChanges: NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>;
}> {
  const canvasOf = new Map<string, { canvas: ScenarioCanvas; index: number }>();
  for (const canvas of canvases) {
    canvas.steps.forEach((step, index) => {
      if (!canvasOf.has(step.stepRef)) canvasOf.set(step.stepRef, { canvas, index });
    });
  }
  const steps = [...new Set(scenePlan.beats.map((beat) => beat.contentStepRef).filter((step) => panelOf.has(step)))];
  const total = steps.length;
  const seenSteps = new Set<string>();
  return scenePlan.beats.flatMap((beat) => {
    const canvas = canvasOf.get(beat.contentStepRef);
    if (canvas && !seenSteps.has(beat.contentStepRef)) {
      seenSteps.add(beat.contentStepRef);
      const nodeId = scenarioNodeId(beat.id);
      const visual = canvas.canvas.visual;
      const parts = scenarioPartNames(visual);
      const shown = new Set<string>();
      for (let index = 0; index <= canvas.index; index++) {
        for (const batch of canvas.canvas.steps[index]!.reveal) {
          for (const id of batch) {
            const column = scenarioColumnPartOf(visual, id);
            if (column) shown.add(column);
            const part = scenarioPartOf(visual, id);
            if (part) shown.add(part);
          }
        }
      }
      const progress = options.progress !== false && canvas.canvas.steps.length > 1 ? `${canvas.index + 1} / ${canvas.canvas.steps.length}` : undefined;
      // 每拍只把当前可见的列 / 实体 / 关系交给组件，隐藏的列不再占宽度，场景随讲解逐步铺开。
      const shownEntities = new Set(visual.entities.filter((entity) => shown.has(`${P.entity}${entity.id}`)).map((entity) => entity.id));
      const visible: ScenarioVisual = {
        ...visual,
        columns: visual.columns
          .map((column) => ({ ...column, entities: column.entities.filter((id) => shownEntities.has(id)) }))
          .filter((column) => column.entities.length > 0),
        entities: visual.entities.filter((entity) => shownEntities.has(entity.id)),
        ...(visual.tags ? { tags: visual.tags.filter((tag) => shownEntities.has(tag.entity) && shown.has(`${P.tag}${tag.id}`)) } : {}),
        ...(visual.relations
          ? { relations: visual.relations.filter((relation) => shownEntities.has(relation.from) && shownEntities.has(relation.to) && shown.has(`${P.relation}${relation.id}`)) }
          : {}),
        ...(visual.marks ? { marks: visual.marks.filter((mark) => shownEntities.has(mark.entity) && shown.has(`${P.mark}${mark.id}`)) } : {}),
      };
      const nodeVisual = visible.columns.length > 0 && visible.entities.length > 0 ? visible : visual;
      return [{
        node: {
          id: nodeId,
          beatId: beat.id,
          componentType,
          props: { ...nodeVisual, ...(progress ? { progress } : {}) } as unknown as Record<string, unknown>,
          layoutIntent: { region: "overlay" as const },
        },
        partChanges: [],
      }];
    }
    const panel = panelOf.get(beat.contentStepRef);
    if (!panel || seenSteps.has(beat.contentStepRef)) return [];
    seenSteps.add(beat.contentStepRef);
    const nodeId = scenarioNodeId(beat.id);
    const progress = options.progress !== false && total > 1 ? `${steps.indexOf(beat.contentStepRef) + 1} / ${total}` : undefined;
    const sentences = Math.max(1, beat.narration.sentences.length);
    const batches = panel.reveal.length;
    const revealed = new Set<string>();
    const partChanges: Array<{ part: string; action: "show"; sentence: number; group: number }> = [];
    // 一批是一组：同组一起出现（句数少于批数时几批同在一句，按组先后出现，留出看的时间）。
    const show = (part: string, sentence: number, group: number) => {
      if (revealed.has(part)) return;
      revealed.add(part);
      partChanges.push({ part: `${nodeId}#${part}`, action: "show", sentence, group });
    };
    panel.reveal.forEach((batch, i) => {
      const sentence = Math.floor((i * sentences) / batches);
      for (const elementId of batch) {
        const column = scenarioColumnPartOf(panel.visual, elementId);
        if (column) show(column, sentence, i);
        const part = scenarioPartOf(panel.visual, elementId);
        if (part) show(part, sentence, i);
      }
    });
    for (const part of scenarioPartNames(panel.visual)) show(part, sentences - 1, batches);
    return [{
      node: {
        id: nodeId,
        beatId: beat.id,
        componentType,
        props: { ...panel.visual, ...(progress ? { progress } : {}) } as unknown as Record<string, unknown>,
        layoutIntent: { region: "overlay" as const },
      },
      partChanges,
    }];
  });
}
