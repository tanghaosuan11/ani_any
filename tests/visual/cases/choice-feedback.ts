import { boardRecipe } from "@aniany/components";
import { defineVisualCase } from "../../../scripts/lib/visual-case";

export default defineVisualCase({
  name: "choice-feedback",
  nodes: [
    {
      id: "n-1",
      componentType: "board",
      props: {
        panel: true,
        blocks: [
          { id: "stem", text: "关于牛顿第一定律，下列说法正确的是？" },
          { id: "a", text: "A. 物体不受力时一定保持静止" },
          { id: "b", text: "B. 物体不受力时保持静止或匀速直线运动" },
          { id: "c", text: "C. 力是维持物体运动的原因" },
        ],
      },
    },
  ],
  recipes: [boardRecipe()],
  interactions: [
    {
      id: "choice-1",
      kind: "choice",
      options: [
        { id: "a", nodeId: "n-1", part: "a" },
        { id: "b", nodeId: "n-1", part: "b" },
        { id: "c", nodeId: "n-1", part: "c" },
      ],
      correct: ["b"],
    },
  ],
  actions: [{ kind: "answer", interactionId: "choice-1", options: ["b"] }],
  narration: "选择题反馈基线",
});
