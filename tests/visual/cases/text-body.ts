import { paragraphRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "text-body",
  paragraphRecipe("text"),
  {
    text: "物体的加速度与所受合外力成正比，与质量成反比。把这两条合在一起，就得到牛顿第二定律 F = ma；它只在惯性参考系里成立。",
  },
  { narration: "正文排版基线" }
);
