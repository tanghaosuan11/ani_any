import { paragraphRecipe } from "@aniany/components";
import { defineVisualCase } from "../../../scripts/lib/visual-case";

export default defineVisualCase({
  name: "text-response",
  nodes: [{ id: "n-1", componentType: "text", props: { text: "为什么说力不是维持物体运动的原因？" } }],
  recipes: [paragraphRecipe("text")],
  interactions: [
    {
      id: "text-1",
      kind: "text",
      label: "你的理由",
      placeholder: "写出你的判断依据……",
      multiline: true,
      minLength: 5,
      pauseBeat: "b1",
    },
  ],
  actions: [{ kind: "text", interactionId: "text-1", value: "因为力改变运动状态，而不是维持运动。" }],
  narration: "自由文字基线",
});
