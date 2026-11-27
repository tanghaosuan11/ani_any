import { boardRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "board-problem",
  boardRecipe(),
  {
    panel: true,
    blocks: [
      { id: "stem", text: "一辆汽车以 20 m/s 的速度匀速行驶，刹车后加速度大小为 5 m/s²，求刹车距离。" },
      { id: "a", text: "A. 20 m" },
      { id: "b", text: "B. 40 m" },
      { id: "c", text: "C. 60 m" },
    ],
    marks: [{ id: "m1", block: "stem", start: 5, end: 15 }],
  },
  { narration: "原题题板基线" }
);
