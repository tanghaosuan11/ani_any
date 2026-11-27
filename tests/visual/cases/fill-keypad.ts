import { paragraphRecipe } from "@aniany/components";
import { defineVisualCase } from "../../../scripts/lib/visual-case";

export default defineVisualCase({
  name: "fill-keypad",
  nodes: [{ id: "n-1", componentType: "text", props: { text: "解不等式：2x + 3 > 7" } }],
  recipes: [paragraphRecipe("text")],
  interactions: [
    {
      id: "fill-1",
      kind: "fill",
      input: "text",
      answers: ["x > 2"],
      keypad: true,
      label: "解集",
      pauseBeat: "b1",
    },
  ],
  narration: "填空符号键盘基线",
  at: 1_000_000,
});
