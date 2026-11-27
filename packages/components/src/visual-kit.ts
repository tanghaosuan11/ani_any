import type { ComponentRecipe, VisualCatalog, VisualCatalogEntry } from "@aniany/contracts";
import { annotationRecipe } from "./annotation";
import { boardRecipe } from "./board";
import { comparisonRecipe } from "./comparison";
import { equationRecipe } from "./equation";
import { flowChartRecipe } from "./flowchart";
import { geometryRecipe } from "./geometry";
import { entryRecipe, knowledgeCardRecipe } from "./knowledge-card";
import { objectsRecipe } from "./objects";
import { paragraphRecipe } from "./paragraph";
import { plotRecipe } from "./plot";
import { procedureStepRecipe } from "./procedure-step";
import { relationDiagramRecipe } from "./relation";
import { scenarioRecipe } from "./scenario";
import { stepsRecipe } from "./steps";
import { timelineRecipe } from "./timeline";

/** 组件清单与能力目录的组合；领域装配只在基础 kit 上追加自己的组件。 */
export interface VisualKit {
  components: readonly ComponentRecipe[];
  catalog: readonly VisualCatalogEntry[];
}

export function extendVisualKit(base: VisualKit, extra: Partial<VisualKit>): VisualKit {
  return {
    components: [...base.components, ...(extra.components ?? [])],
    catalog: [...base.catalog, ...(extra.catalog ?? [])],
  };
}

export function visualCatalogOf(kit: VisualKit): VisualCatalog {
  return { entries: [...kit.catalog] };
}

export const textKit: VisualKit = {
  components: [paragraphRecipe("text")],
  catalog: [{ capability: "visual.text", slot: "beat.primary", source: "component", summary: "文本" }],
};

export const generalKit: VisualKit = extendVisualKit(textKit, {
  components: [
    equationRecipe(),
    stepsRecipe("steps"),
    procedureStepRecipe(),
    timelineRecipe(),
    comparisonRecipe(),
    relationDiagramRecipe({ type: "diagram" }),
    plotRecipe("plot"),
    boardRecipe("board"),
    annotationRecipe("annotation"),
    knowledgeCardRecipe("knowledge-card"),
    entryRecipe("entry"),
    scenarioRecipe("scenario"),
    flowChartRecipe("flowchart"),
    geometryRecipe("geometry"),
    objectsRecipe("objects"),
  ],
  catalog: [
    { capability: "visual.equation.transform", slot: "beat.primary", source: "component", summary: "方程变换" },
    { capability: "visual.steps", slot: "beat.primary", source: "component", summary: "要点/步骤列表" },
    { capability: "visual.procedure-step", slot: "beat.primary", source: "component", summary: "当前步骤卡", fallbacks: ["visual.steps", "visual.text"] },
    { capability: "visual.timeline", slot: "scene.main", source: "component", summary: "时间轴" },
    { capability: "visual.compare", slot: "scene.main", source: "component", summary: "对比栏" },
    { capability: "visual.diagram.relation", slot: "beat.primary", source: "component", summary: "关系图" },
    { capability: "visual.plot", slot: "beat.primary", source: "engine", summary: "坐标图（数轴/区间）" },
    { capability: "visual.board", slot: "scene.board", source: "component", summary: "题板" },
    { capability: "visual.annotation", slot: "scene.board", source: "component", summary: "标注" },
    { capability: "visual.reference", slot: "scene.reference", source: "component", summary: "参考内容" },
    { capability: "visual.entry", slot: "ui.overlay", source: "component", summary: "回看入口" },
    { capability: "visual.scenario", slot: "step.overlay", source: "plan", summary: "情景面板" },
    { capability: "visual.flow", slot: "scene.main", source: "plan", summary: "解题 / 操作流程图" },
    { capability: "visual.geometry", slot: "beat.primary", source: "component", summary: "几何图" },
    { capability: "visual.objects", slot: "beat.primary", source: "engine", summary: "通用物体 / 卡片场景", fallbacks: ["visual.steps", "visual.text"] },
  ],
});
