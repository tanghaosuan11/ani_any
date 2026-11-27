import { paragraphRecipe } from "@aniany/components";
import { defineVisualCase } from "../../../scripts/lib/visual-case";

export default defineVisualCase({
  name: "match-feedback",
  nodes: [{ id: "n-1", componentType: "text", props: { text: "把概念和定义配对" } }],
  recipes: [paragraphRecipe("text")],
  interactions: [
    {
      id: "match-1",
      kind: "match",
      items: [
        { id: "a", label: "力" },
        { id: "b", label: "质量" },
      ],
      targets: [
        { id: "1", label: "改变运动状态" },
        { id: "2", label: "惯性大小" },
      ],
      correct: { a: "1", b: "2" },
      label: "配对",
      pauseBeat: "b1",
    },
  ],
  actions: [{ kind: "match", interactionId: "match-1", assignments: { a: "1", b: "2" } }],
  narration: "配对反馈基线",
});
