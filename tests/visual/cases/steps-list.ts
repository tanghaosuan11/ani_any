import { stepsRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "steps-list",
  stepsRecipe(),
  {
    title: "求根公式的用法",
    items: [
      "先把方程整理成 ax² + bx + c = 0 的标准形。",
      "确认 a ≠ 0，再代入求根公式 x = (-b ± √(b² - 4ac)) / 2a。",
      "判别式大于零有两个实根，等于零有一个，小于零没有实根。",
    ],
  },
  { narration: "要点排版基线" }
);
