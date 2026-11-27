import { equationRecipe, paragraphRecipe } from "@aniany/components";
import { defineVisualCase } from "../../../scripts/lib/visual-case";

export default defineVisualCase({
  name: "equation-stack",
  recipes: [paragraphRecipe("text"), equationRecipe()],
  nodes: [
    { id: "n1", componentType: "equation", props: { latex: "2x + 3 = 7" } },
    { id: "n2", componentType: "text", props: { text: "两边同时减去 3" } },
    { id: "n3", componentType: "equation", props: { latex: "2x = 4" } },
  ],
  layout: { template: "flow", widthBudget: "wide", overflow: "pan" },
  narration: "解方程",
});
