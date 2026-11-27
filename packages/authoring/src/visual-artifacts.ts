import type {
  FigurePlan,
  FigurePlanBundle,
  FlowChart,
  FlowPlanBundle,
  ScenarioBundle,
  ScenarioCanvas,
  ScenarioPanel,
  VisualCatalog,
  VisualSlot,
} from "@aniany/contracts";

/**
 * 可选画面产物的统一视图。
 *
 * figure-plan / scenario / flow-plan 的持久化合同不变；composition 侧只在入口把它们
 * 转成「能力 + 槽位 + 作用域 + 数据」，解析器按能力取用，不依赖各阶段的 bundle 形状。
 * 新增产物只需加一个适配分支，解析器与槽位逻辑不变。
 */

export interface VisualArtifactEntry {
  capability: string;
  slot: VisualSlot;
  scope: "beat" | "step" | "scene" | "lesson";
  ref?: string;
  data: unknown;
}

export interface VisualArtifactBundles {
  figurePlans?: FigurePlanBundle;
  scenarios?: ScenarioBundle;
  flowPlan?: FlowPlanBundle;
}

export interface VisualArtifactIndex {
  /** 按 beat + 能力取示意图计划；整题图只消费一次（与旧的 figurePlanPicker 行为一致）。 */
  figurePlan(beatId: string, capability: string): FigurePlan | undefined;
  scenarioPanel(stepRef: string): ScenarioPanel | undefined;
  scenarioPanels(): ReadonlyMap<string, ScenarioPanel>;
  scenarioCanvases(): readonly ScenarioCanvas[];
  flowChart(): FlowChart | undefined;
  /** 统一视图（诊断、测试、产物面板用）。 */
  entries(): VisualArtifactEntry[];
}

/** 从目录里拿「产物 domain → 能力」的映射；没有配置时保持旧行为（任何计划都可用）。 */
function domainCapabilities(catalog?: VisualCatalog): Map<string, string> {
  const map = new Map<string, string>();
  for (const entry of catalog?.entries ?? []) {
    if (entry.artifactDomain) map.set(entry.artifactDomain, entry.capability);
  }
  return map;
}

export function createVisualArtifacts(bundles: VisualArtifactBundles, catalog?: VisualCatalog): VisualArtifactIndex {
  const byDomain = domainCapabilities(catalog);
  const usedPlans = new Set<number>();
  const panels = new Map((bundles.scenarios?.panels ?? []).map((panel) => [panel.stepRef, panel]));

  return {
    figurePlan(beatId, capability) {
      const bundle = bundles.figurePlans;
      if (!bundle || bundle.plans.length === 0) return undefined;
      // 多领域同课时 entry 自带 capability；单领域时按目录的 domain → 能力映射。
      const matchesCapability = (entry: (typeof bundle.plans)[number]): boolean => {
        if (entry.capability) return entry.capability === capability;
        if (byDomain.size === 0) return true; // 旧装配：有就用
        return byDomain.get(entry.domain ?? bundle.domain) === capability;
      };
      const index = bundle.plans.findIndex(
        (entry, i) => !usedPlans.has(i) && matchesCapability(entry) && (entry.beatId === beatId || entry.beatId === undefined)
      );
      if (index < 0) return undefined;
      usedPlans.add(index);
      return bundle.plans[index]!.plan;
    },

    scenarioPanel(stepRef) {
      return panels.get(stepRef);
    },

    scenarioPanels() {
      return panels;
    },

    scenarioCanvases() {
      return bundles.scenarios?.canvases ?? [];
    },

    flowChart() {
      return bundles.flowPlan?.chart;
    },

    entries() {
      const entries: VisualArtifactEntry[] = [];
      const figureBundle = bundles.figurePlans;
      if (figureBundle) {
        for (const entry of figureBundle.plans) {
          const domain = entry.domain ?? figureBundle.domain;
          const capability = entry.capability ?? byDomain.get(domain) ?? `visual.figure.${domain}`;
          entries.push({
            capability,
            slot: "beat.primary",
            scope: entry.beatId ? "beat" : "lesson",
            ...(entry.beatId ? { ref: entry.beatId } : {}),
            data: entry.plan,
          });
        }
      }
      for (const panel of panels.values()) {
        entries.push({ capability: "visual.scenario", slot: "step.overlay", scope: "step", ref: panel.stepRef, data: panel });
      }
      const chart = bundles.flowPlan?.chart;
      if (chart) entries.push({ capability: "visual.flow", slot: "scene.main", scope: "lesson", data: chart });
      return entries;
    },
  };
}
