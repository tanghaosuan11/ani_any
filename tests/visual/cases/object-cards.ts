import { objectsRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "object-cards",
  objectsRecipe(),
  {
    title: "出牌规则",
    layout: "row",
    items: [
      { id: "play", kind: "card", label: "出牌", detail: "和桌面牌同色或同数字", tone: "primary" },
      { id: "draw", kind: "object", label: "摸牌" },
      { id: "uno", kind: "card", label: "喊 UNO", detail: "只剩一张牌时必须喊", tone: "warn" },
    ],
    relations: [
      { id: "r1", from: "play", to: "draw", kind: "arrow" },
      { id: "r2", from: "draw", to: "uno", kind: "arrow" },
    ],
  },
  { narration: "通用卡片场景基线" }
);
