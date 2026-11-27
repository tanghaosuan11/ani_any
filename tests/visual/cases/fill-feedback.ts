import { paragraphRecipe } from "@aniany/components";
import { defineVisualCase } from "../../../scripts/lib/visual-case";

export default defineVisualCase({
  name: "fill-feedback",
  nodes: [{ id: "n-1", componentType: "text", props: { text: "解方程：2x + 3 = 7" } }],
  recipes: [paragraphRecipe("text")],
  interactions: [
    {
      id: "fill-1",
      kind: "fill",
      input: "number",
      answers: ["2"],
      tolerance: 0.01,
      label: "x =",
      pauseBeat: "b1",
    },
  ],
  actions: [{ kind: "fill", interactionId: "fill-1", value: "2" }],
  narration: "填空反馈基线",
});
