import { mechanicsRecipe } from "@aniany/components";
import { mechanicsGolden } from "../../fixtures/golden";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase("mechanics", mechanicsRecipe(), mechanicsGolden.spec, {
  layout: { contentFit: "fill" },
  narration: "示意图讲解旁白，用于让节点在时间轴中保持可见。",
});
