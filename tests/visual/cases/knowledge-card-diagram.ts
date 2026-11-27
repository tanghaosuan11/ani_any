import { knowledgeCardRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "knowledge-card-diagram",
  knowledgeCardRecipe(),
  {
    title: "机会成本",
    mode: "diagram",
    progress: 4,
    progressLabel: "概念",
    concepts: [
      { id: "choice", label: "机会成本", description: "为了得到某物而放弃的最高价值替代方案。" },
      { id: "scarcity", label: "稀缺性", description: "资源有限，必须做选择。" },
      { id: "alternative", label: "替代方案", description: "与所选方案竞争的其他用途。" },
      { id: "sunk", label: "沉没成本", description: "已经发生且无法收回的成本。" },
    ],
    relations: [
      { id: "r1", kind: "contains", fromRef: "choice", toRef: "scarcity" },
      { id: "r2", kind: "depends", fromRef: "choice", toRef: "alternative" },
      { id: "r3", kind: "contrasts", fromRef: "choice", toRef: "sunk" },
    ],
    relationLabels: { contains: "包含", depends: "依赖", contrasts: "对比" },
  },
  {
    layout: { contentFit: "fill" },
    viewport: { width: 1920, height: 1080 },
    narration: "知识卡关系图基线",
  }
);
