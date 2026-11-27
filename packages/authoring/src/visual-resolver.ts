import type { BeatPlan, ComponentSnapshot, DirectionPlan, FlowChartMode, VisualCatalog } from "@aniany/contracts";
import { contentNodeOf, type ContentNodeContext, type DocumentNode } from "./composition-content";
import { planFlowScenes, type FlowScene } from "./composition-flow";
import { scenarioOverlays } from "./composition-scenario";
import type { VisualArtifactIndex } from "./visual-artifacts";
import { primaryCapabilitiesFor } from "./visual-catalog";

/** 画面解析器：把能力意图与产物可用性落到具体槽位；节点构造仍在各 builder。 */

export interface BeatVisualContext extends ContentNodeContext {
  visualCatalog?: VisualCatalog;
  artifacts?: VisualArtifactIndex;
}

export function resolveBeatVisual(beat: BeatPlan, ctx: BeatVisualContext): DocumentNode | undefined {
  return contentNodeOf(beat, {
    ...ctx,
    requiredCapabilities: primaryCapabilitiesFor(beat.visual.requiredCapabilities, ctx.visualCatalog),
    ...(ctx.artifacts
      ? { planFor: (capability: string) => ctx.artifacts!.figurePlan(beat.id, capability) }
      : ctx.planFor
        ? { planFor: ctx.planFor }
        : {}),
  });
}

export interface FlowResolution {
  /** 实现 visual.flow 的组件类型；没有组件时 undefined。 */
  componentType?: string;
  scenes: Map<string, FlowScene>;
}

/** 侧栏流程图：有 chart 且有能力组件时，按幕计算节点与出现顺序；否则空。 */
export function resolveFlowScenes(
  directionPlan: DirectionPlan,
  components: ComponentSnapshot,
  artifacts: VisualArtifactIndex | undefined,
  templateOf: (scene: DirectionPlan["scenes"][number]) => string | undefined,
  mode: FlowChartMode = "solve"
): FlowResolution {
  const manifest = components.components.find((component) => component.implements.includes("visual.flow"));
  const chart = artifacts?.flowChart();
  if (!manifest || !chart) return { ...(manifest ? { componentType: manifest.type } : {}), scenes: new Map() };
  return { componentType: manifest.type, scenes: planFlowScenes(directionPlan, chart, manifest.type, templateOf, mode) };
}

export interface ScenarioResolution {
  /** 实现 visual.scenario 的组件类型；没有组件时 undefined。 */
  componentType?: string;
  overlays: ReturnType<typeof scenarioOverlays>;
}

/** 步骤浮层：每个步骤第一个 beat 弹出；没有组件或面板时为空。 */
export function resolveScenarioOverlays(
  scenePlan: DirectionPlan["scenes"][number],
  components: ComponentSnapshot,
  artifacts: VisualArtifactIndex | undefined,
  options: { progress?: boolean } = {}
): ScenarioResolution {
  const manifest = components.components.find((component) => component.implements.includes("visual.scenario"));
  if (!manifest) return { overlays: [] };
  return {
    componentType: manifest.type,
    overlays: scenarioOverlays(scenePlan, artifacts?.scenarioPanels() ?? new Map(), manifest.type, options, artifacts?.scenarioCanvases() ?? []),
  };
}
