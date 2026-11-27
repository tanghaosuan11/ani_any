import type { ComponentSnapshot, ContentModel, DirectionPlan, FlowPlanBundle, SceneDocument, Step } from "@aniany/contracts";
import type { DocumentNode } from "./composition-content";

/**
 * 对比幕：contentModel 是 comparative 时，把同幕对象收进一张对比栏。
 * 只读步骤 / 实体事实；不改 direction / flow-plan 合同。
 */

type ScenePlan = DirectionPlan["scenes"][number];
type PartChange = NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>[number];

export interface ComparisonScene {
  node: DocumentNode;
  partChanges: Map<string, PartChange[]>;
  spotlight: Map<string, string[]>;
  revealedSteps: Map<string, string>;
}

export function comparisonComponent(components: ComponentSnapshot): string | undefined {
  return components.components.find((component) => component.implements.includes("visual.compare"))?.type;
}

function labelOf(step: Step, contentModel: ContentModel): string | undefined {
  const description = step.description ?? "";
  return contentModel.entities
    .map((entity) => entity.label)
    .filter((label): label is string => typeof label === "string" && description.startsWith(label))
    .sort((a, b) => b.length - a.length)[0];
}

function pointOf(text: string, title: string | undefined): string[] {
  const withoutTitle = title && text.startsWith(title) ? text.slice(title.length).replace(/^[的：:，,\s]+/, "") : text;
  return withoutTitle
    .split(/[；;]/)
    .map((point) => point.trim())
    .filter((point) => point.length > 0)
    .map((point) =>
      point
        .replace(/^主要优势是/, "优势：")
        .replace(/^主要短板是/, "短板：")
        .replace(/^优势是/, "优势：")
        .replace(/^短板是/, "短板：")
    );
}

function stepsOf(scene: ScenePlan, contentModel: ContentModel): Step[] {
  const byId = new Map((contentModel.steps ?? []).map((step) => [step.id, step]));
  const seen = new Set<string>();
  const steps: Step[] = [];
  for (const beat of scene.beats) {
    if (seen.has(beat.contentStepRef)) continue;
    seen.add(beat.contentStepRef);
    const step = byId.get(beat.contentStepRef);
    if (!step || step.kind === "knowledge") continue;
    steps.push(step);
  }
  return steps;
}

function dimensionLabels(step: Step | undefined, contentModel: ContentModel, columns: Set<string>): string[] {
  const description = step?.description;
  if (!description) return [];
  return contentModel.entities
    .map((entity) => entity.label)
    .filter((label): label is string => typeof label === "string" && !columns.has(label) && description.includes(label))
    .sort((a, b) => description.indexOf(a) - description.indexOf(b));
}

/** 哪些幕走对比栏：comparative、组件存在、没有 reference / material / 宿主交互、至少两栏。 */
export function planComparisonScenes(
  directionPlan: Pick<DirectionPlan, "scenes">,
  contentModel: ContentModel,
  flowPlan: FlowPlanBundle | undefined,
  components: ComponentSnapshot
): Map<string, ComparisonScene> {
  const componentType = comparisonComponent(components);
  if (contentModel.kind !== "comparative" || contentModel.layout === "timeline" || flowPlan?.chart || !componentType) return new Map();
  const needsHost = (intent: ScenePlan["beats"][number]["interactionIntents"][number]): boolean =>
    intent.requiredCapabilities.includes("interaction.choice") || intent.requiredCapabilities.includes("interaction.slider");
  const result = new Map<string, ComparisonScene>();
  for (const scene of directionPlan.scenes) {
    if (scene.beats.some((beat) => beat.visual.reference || beat.visual.focus === "material")) continue;
    if (scene.beats.some((beat) => beat.interactionIntents.some(needsHost))) continue;
    const steps = stepsOf(scene, contentModel);
    const columns = steps
      .map((step) => ({ step, title: labelOf(step, contentModel) }))
      .filter((item): item is { step: Step; title: string } => item.title !== undefined);
    const matrixTable = contentModel.comparison;
    const tableLabels = new Set(matrixTable?.columns.map((column) => column.label) ?? []);
    if (matrixTable && (columns.length < 2 || !columns.every((column) => tableLabels.has(column.title)))) {
      const footer = steps.filter((step) => step.kind !== "knowledge" && step.kind !== "conclusion").at(-1)?.description?.trim();
      // 只有一个对象有值的维度不是对比，静态矩阵不显示，避免整行「—」。
      const dimensions = matrixTable.dimensions.filter((dimension) =>
        matrixTable.columns.filter((column) => column.values.some((value) => value.dimension === dimension && value.text.trim().length > 0)).length >= 2
      );
      if (dimensions.length < 2) continue;
      const values = dimensions.map((dimension) =>
        matrixTable.columns.map((column) => column.values.find((value) => value.dimension === dimension)?.text ?? "")
      );
      const node: DocumentNode = {
        id: `compare-${scene.id}`,
        beatId: scene.beats[0]!.id,
        componentType,
        props: {
          dimensions,
          columns: matrixTable.columns.map((column) => ({ id: column.ref, title: column.label, points: [] })),
          values,
          mode: "dimensions",
          rowFocus: true,
          ...(footer ? { footer } : {}),
        },
      };
      const rowParts = (row: number) => [
        `row-label-${row}`,
        ...matrixTable.columns.map((column) => `row-${row}-${column.ref}`),
      ];
      const commonLength = (a: string, b: string): number => {
        let best = 0;
        for (let i = 0; i < a.length; i++) {
          for (let j = 0; j < b.length; j++) {
            let n = 0;
            while (a[i + n] === b[j + n] && i + n < a.length && j + n < b.length) n += 1;
            best = Math.max(best, n);
          }
        }
        return best;
      };
      const indexOfStep = (stepRef: string): number => {
        const description = contentModel.steps?.find((step) => step.id === stepRef)?.description ?? "";
        let best = -1;
        let score = 1;
        dimensions.forEach((dimension, index) => {
          const length = commonLength(description, dimension);
          if (length > score) {
            score = length;
            best = index;
          }
        });
        return best;
      };
      const spotlight = new Map<string, string[]>();
      const allColumns = matrixTable.columns.map((column) => `${node.id}#column-${column.ref}`);
      const allRows = dimensions.flatMap((_, row) => rowParts(row).map((part) => `${node.id}#${part}`));
      // 旁白只点名一个对象时，把该列作为本拍焦点；点名多个对象时保持三列并列。
      const narratedColumn = (text: string) => {
        const matches = matrixTable.columns.filter((column) => text.includes(column.label));
        return matches.length === 1 ? matches[0] : undefined;
      };
      const rowOf = new Map(scene.beats.map((beat) => [beat.id, indexOfStep(beat.contentStepRef)] as const));
      const revealFooter = Boolean(footer) && scene.beats.length > 1;
      const partChanges = new Map<string, PartChange[]>();
      let initialized = false;
      let footerShown = false;
      scene.beats.forEach((beat, beatIndex) => {
        const changes: PartChange[] = [];
        const row = rowOf.get(beat.id) ?? -1;
        if (!initialized) {
          if (revealFooter) changes.push({ part: `${node.id}#footer`, action: "hide", sentence: 0, group: 0 });
          initialized = true;
        }
        const stepKind = contentModel.steps?.find((step) => step.id === beat.contentStepRef)?.kind;
        const conclusion = beatIndex === scene.beats.length - 1 || stepKind === "conclusion";
        if (revealFooter && conclusion && !footerShown) {
          footerShown = true;
          changes.push({ part: `${node.id}#footer`, action: "show", sentence: 0, group: 0 });
        }
        if (changes.length > 0) partChanges.set(beat.id, changes);
        if (conclusion) {
          spotlight.set(beat.id, [`${node.id}#dimensions`, ...allColumns, ...allRows, ...(footer ? [`${node.id}#footer`] : [])]);
          return;
        }
        const column = narratedColumn(beat.narration?.text ?? "");
        const base = [`${node.id}#dimensions`, ...(column ? [`${node.id}#column-${column.ref}`] : allColumns)];
        const lit = row >= 0 ? rowParts(row).map((part) => `${node.id}#${part}`) : [];
        if (lit.length > 0 || column) spotlight.set(beat.id, [...base, ...lit]);
      });
      result.set(scene.id, { node, partChanges, spotlight, revealedSteps: new Map() });
      continue;
    }
    if (columns.length < 2) continue;
    const columnIds = new Set(columns.map((column) => column.step.id));
    const columnTitles = new Set(columns.map((column) => column.title));
    const firstColumnIndex = steps.findIndex((step) => columnIds.has(step.id));
    const dimensionsStep = steps.slice(0, firstColumnIndex).find((step) => step.kind !== "conclusion");
    const footerStep = steps.slice(firstColumnIndex + columns.length).find((step) => step.kind !== "conclusion") ?? steps.find((step) => step.kind === "conclusion");
    const table = contentModel.comparison;
    const dimensions = table
      ? table.dimensions.filter((dimension) =>
          table.columns.filter((column) => column.values.some((value) => value.dimension === dimension && value.text.trim().length > 0)).length >= 2
        )
      : dimensionLabels(dimensionsStep, contentModel, columnTitles);
    const footer = footerStep?.description?.trim();

    const id = `compare-${scene.id}`;
    const columnProps = columns.map(({ step, title }) => ({ id: step.id, title, points: pointOf(step.description ?? "", title) }));
    const tableByLabel = new Map(table?.columns.map((column) => [column.label, column] as const));
    const values =
      dimensions.length >= 2 && table && columns.every(({ title }) => tableByLabel.has(title))
        ? dimensions.map((dimension) =>
            columns.map(({ title }) => tableByLabel.get(title)!.values.find((value) => value.dimension === dimension)?.text ?? "")
          )
        : undefined;
    const matrix = columnProps.every(
      (column) => column.points.some((point) => point.startsWith("优势：")) && column.points.some((point) => point.startsWith("短板："))
    );
    const node: DocumentNode = {
      id,
      beatId: scene.beats[0]!.id,
      componentType,
      props: {
        ...(dimensions.length > 0 ? { dimensions } : {}),
        columns: columnProps,
        ...(values ? { values, mode: "dimensions" as const } : matrix ? { mode: "matrix" as const } : {}),
        ...(footer ? { footer } : {}),
      },
    };

    const parts = new Set<string>();
    if (dimensions.length > 0) parts.add("dimensions");
    for (const column of columns) parts.add(`column-${column.step.id}`);
    if (footer) parts.add("footer");
    const partChanges = new Map<string, PartChange[]>();
    const spotlight = new Map<string, string[]>();
    const revealedSteps = new Map<string, string>();
    const shown = new Set<string>();
    const contextParts = dimensions.length > 0 ? [`${id}#dimensions`] : [];
    const allColumnParts = columns.map((column) => `${id}#column-${column.step.id}`);
    let initialized = false;
    for (const beat of scene.beats) {
      const changes: PartChange[] = [];
      if (!initialized) {
        for (const part of parts) changes.push({ part: `${id}#${part}`, action: "hide", sentence: 0, group: 0 });
        initialized = true;
      }
      const step = steps.find((item) => item.id === beat.contentStepRef);
      const part = step && step.id === dimensionsStep?.id ? "dimensions" : step && columnIds.has(step.id) ? `column-${step.id}` : step && step.id === footerStep?.id ? "footer" : undefined;
      if (part && !shown.has(part)) {
        shown.add(part);
        changes.push({ part: `${id}#${part}`, action: "show", sentence: 0, group: 0 });
      }
      if (part) {
        revealedSteps.set(beat.id, beat.contentStepRef);
        const lit =
          step && columnIds.has(step.id)
            ? [...contextParts, `${id}#${part}`]
            : part === "footer"
              ? [...contextParts, ...allColumnParts, `${id}#footer`]
              : [`${id}#${part}`];
        spotlight.set(beat.id, lit);
      }
      if (beat.id === scene.beats.at(-1)?.id) {
        for (const remaining of parts) {
          if (shown.has(remaining)) continue;
          shown.add(remaining);
          changes.push({ part: `${id}#${remaining}`, action: "show", sentence: 0, group: 0 });
        }
      }
      if (changes.length > 0) partChanges.set(beat.id, changes);
    }
    const lastBeat = scene.beats.at(-1);
    if (lastBeat && !spotlight.has(lastBeat.id)) {
      spotlight.set(lastBeat.id, [...contextParts, ...allColumnParts, ...(footer ? [`${id}#footer`] : [])]);
    }
    result.set(scene.id, { node, partChanges, spotlight, revealedSteps });
  }
  return result;
}
