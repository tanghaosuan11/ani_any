import type { ComponentSnapshot, ContentModel, DirectionPlan, FlowPlanBundle, SceneDocument, Step } from "@aniany/contracts";
import type { DocumentNode } from "./composition-content";

/**
 * 时间轴幕：content-model 明确要求 timeline 时，用一张时间轴承载同一幕的事件。
 * 只读步骤事实；不改 direction / flow-plan 合同。
 */

type ScenePlan = DirectionPlan["scenes"][number];
type PartChange = NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>[number];

export interface TimelineScene {
  node: DocumentNode;
  partChanges: Map<string, PartChange[]>;
  spotlight: Map<string, string[]>;
  revealedSteps: Map<string, string>;
}

export function timelineComponent(components: ComponentSnapshot): string | undefined {
  return components.components.find((component) => component.implements.includes("visual.timeline"))?.type;
}

function shortDetail(text: string | undefined): string | undefined {
  const clause = text?.split(/[，。；]/)[0]?.trim();
  return clause && clause.length > 0 ? clause : undefined;
}

function eventOf(step: Step): { title: string; detail?: string; marker?: string } {
  const description = step.description?.trim();
  const title = step.title?.trim();
  if (title) {
    const detail = description && description !== title ? shortDetail(description) : undefined;
    return { title, ...(detail ? { detail } : {}) };
  }
  if (!description) return { title: step.id };
  const colon = description.search(/[：:]/);
  if (colon > 0 && colon <= 24) {
    const detail = shortDetail(description.slice(colon + 1));
    return { title: description.slice(0, colon).trim(), ...(detail ? { detail } : {}) };
  }
  return { title: description };
}

function markerOf(step: Step): string | undefined {
  return step.description?.match(/(\d{3,4})\s*年/)?.[1];
}

function timelineSteps(scenePlan: ScenePlan, contentModel: ContentModel): Array<{ step: Step; beatId: string }> {
  const byId = new Map((contentModel.steps ?? []).map((step) => [step.id, step]));
  const seen = new Set<string>();
  const events: Array<{ step: Step; beatId: string }> = [];
  for (const beat of scenePlan.beats) {
    if (seen.has(beat.contentStepRef)) continue;
    seen.add(beat.contentStepRef);
    const step = byId.get(beat.contentStepRef);
    if (!step || step.kind === "knowledge" || step.kind === "conclusion") continue;
    events.push({ step, beatId: beat.id });
  }
  return events;
}

function specialized(step: Step, contentModel: ContentModel): boolean {
  return Boolean(
    step.formula ||
      contentModel.plots?.some((plot) => plot.stepRef === step.id) ||
      contentModel.geometry?.some((geometry) => geometry.stepRef === step.id)
  );
}

/** 哪些幕走时间轴：用户要求 timeline、组件存在、没有参考 / 材料 / 需要宿主的交互 / 专用画面。 */
export function planTimelineScenes(
  directionPlan: Pick<DirectionPlan, "scenes">,
  contentModel: ContentModel,
  flowPlan: FlowPlanBundle | undefined,
  components: ComponentSnapshot
): Map<string, TimelineScene> {
  const componentType = timelineComponent(components);
  if (contentModel.layout !== "timeline" || !componentType) return new Map();
  const needsHost = (intent: ScenePlan["beats"][number]["interactionIntents"][number]): boolean =>
    intent.requiredCapabilities.includes("interaction.choice") || intent.requiredCapabilities.includes("interaction.slider");
  const result = new Map<string, TimelineScene>();
  for (const scene of directionPlan.scenes) {
    if (scene.beats.some((beat) => beat.visual.reference || beat.visual.focus === "material")) continue;
    if (scene.beats.some((beat) => beat.interactionIntents.some(needsHost))) continue;
    const steps = timelineSteps(scene, contentModel);
    if (steps.length < 2 || steps.some(({ step }) => specialized(step, contentModel))) continue;

    const events = steps.map(({ step }) => ({ id: step.id, ...eventOf(step), ...(markerOf(step) ? { marker: markerOf(step)! } : {}) }));
    const id = `timeline-${scene.id}`;
    const firstBeatId = steps[0]!.beatId;
    const node: DocumentNode = {
      id,
      beatId: firstBeatId,
      componentType,
      props: { events },
    };

    const partChanges = new Map<string, PartChange[]>();
    const spotlight = new Map<string, string[]>();
    const revealedSteps = new Map<string, string>();
    const shown = new Set<string>();
    const allEventParts = steps.map(({ step }) => `${id}#event-${step.id}`);
    let initialized = false;
    for (const beat of scene.beats) {
      const changes: PartChange[] = [];
      if (!initialized) {
        for (const { step } of steps) changes.push({ part: `${id}#event-${step.id}`, action: "hide", sentence: 0, group: 0 });
        initialized = true;
      }
      const step = steps.find((item) => item.step.id === beat.contentStepRef);
      if (step) {
        if (!shown.has(step.step.id)) {
          shown.add(step.step.id);
          changes.push({ part: `${id}#event-${step.step.id}`, action: "show", sentence: 0, group: 0 });
          revealedSteps.set(beat.id, step.step.id);
        }
        spotlight.set(beat.id, [`${id}#event-${step.step.id}`]);
      }
      if (beat.id === scene.beats.at(-1)?.id) {
        for (const { step: event } of steps) {
          if (shown.has(event.id)) continue;
          shown.add(event.id);
          changes.push({ part: `${id}#event-${event.id}`, action: "show", sentence: 0, group: 0 });
        }
        if (!step || step.step.kind === "conclusion") spotlight.set(beat.id, allEventParts);
      }
      if (changes.length > 0) partChanges.set(beat.id, changes);
    }
    result.set(scene.id, { node, partChanges, spotlight, revealedSteps });
  }
  return result;
}
