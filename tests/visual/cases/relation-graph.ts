import type { ContentModel } from "@aniany/contracts";
import { buildRelationDiagram, relationDiagramRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const contentModel = {
  entities: [
    { id: "force", kind: "concept", label: "合外力" },
    { id: "mass", kind: "concept", label: "质量" },
    { id: "accel", kind: "concept", label: "加速度" },
    { id: "motion", kind: "concept", label: "运动状态" },
  ],
  relations: [
    { id: "r1", kind: "causes", fromRef: "force", toRef: "accel" },
    { id: "r2", kind: "depends", fromRef: "accel", toRef: "mass" },
    { id: "r3", kind: "causes", fromRef: "accel", toRef: "motion" },
    { id: "r4", kind: "contains", fromRef: "motion", toRef: "force" },
  ],
} as unknown as ContentModel;

const spec = buildRelationDiagram(contentModel)!;

export default recipeCase("relation-graph", relationDiagramRecipe({ type: "diagram" }), spec, {
  narration: "关系图基线",
});
