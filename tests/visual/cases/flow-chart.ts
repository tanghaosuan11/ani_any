import { flowChartRecipe, type FlowChartProps } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const props: FlowChartProps = {
  nodes: [
    { id: "g", kind: "given", text: "初速度 20 m/s，加速度大小 4 m/s²", stepRef: "s1" },
    { id: "t", kind: "step", text: "停车时间 t停 = v0/|a| = 20/4 = 5 s", detail: "车在 5 s 时已经停下", stepRef: "s2" },
    { id: "q", kind: "decision", text: "6 s 比 5 s 长吗？", stepRef: "s3" },
    { id: "w", kind: "wrong", text: "直接代入 t = 6 s，得 48 m", detail: "错在把 6 s 全当成运动时间", stepRef: "s3" },
    { id: "x", kind: "result", text: "只算前 5 s：x = v0²/(2|a|) = 50 m", stepRef: "s4" },
  ],
  edges: [
    { id: "e1", from: "g", to: "t", label: "车什么时候停？" },
    { id: "e2", from: "t", to: "q", label: "和 6 s 比" },
    { id: "e3", from: "q", to: "w", label: "直接套公式" },
    { id: "e4", from: "q", to: "x", label: "是：后 1 s 不动" },
  ],
};

export default recipeCase("flow-chart", flowChartRecipe(), props, { layout: { contentFit: "fill" }, viewport: { width: 1280, height: 900 }, narration: "解题流程图基线" });
