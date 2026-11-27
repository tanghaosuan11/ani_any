import { paragraphRecipe } from "@aniany/components";
import { defineVisualCase } from "../../../scripts/lib/visual-case";

export default defineVisualCase({
  name: "fill-multi",
  nodes: [{ id: "n-1", componentType: "text", props: { text: "解方程组：x + y = 5，x − y = 1" } }],
  recipes: [paragraphRecipe("text")],
  interactions: [
    {
      id: "fill-1",
      kind: "fill",
      label: "最终答案",
      scoring: "partial",
      blanks: [
        { id: "x", label: "x =", input: "number", answers: ["3"] },
        { id: "y", label: "y =", input: "number", answers: ["2"] },
      ],
      pauseBeat: "b1",
    },
  ],
  actions: [{ kind: "fill-blanks", interactionId: "fill-1", values: { x: "3", y: "4" } }],
  narration: "多空填空基线",
});
