import { objectsRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "object-steps",
  objectsRecipe(),
  {
    title: "出牌流程",
    layout: "column",
    items: [
      { id: "prepare", kind: "object", label: "准备" },
      { id: "play", kind: "object", label: "出牌", tone: "primary" },
      { id: "draw", kind: "object", label: "摸牌" },
      { id: "uno", kind: "object", label: "喊 UNO" },
      { id: "score", kind: "object", label: "胜负" },
    ],
  },
  { narration: "procedural 步骤卡片基线" }
);
