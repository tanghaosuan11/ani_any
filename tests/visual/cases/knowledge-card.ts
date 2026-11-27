import { knowledgeCardRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "knowledge-card",
  knowledgeCardRecipe(),
  {
    title: "牛顿第二定律",
    mode: "full",
    concepts: [
      { id: "force", label: "合外力", description: "物体所受各力的矢量和。" },
      { id: "mass", label: "质量", description: "物体惯性大小的量度。" },
      { id: "accel", label: "加速度", description: "速度对时间的变化率。" },
    ],
    relations: [
      { id: "r1", kind: "causes", fromRef: "force", toRef: "accel" },
      { id: "r2", kind: "depends", fromRef: "accel", toRef: "mass" },
    ],
    relationLabels: { causes: "产生", depends: "依赖" },
  },
  { viewport: { width: 1920, height: 1080 }, narration: "知识卡片基线" }
);
