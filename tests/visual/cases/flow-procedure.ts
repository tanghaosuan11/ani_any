import { flowChartRecipe, type FlowChartProps } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const props: FlowChartProps = {
  mode: "procedure",
  nodes: [
    { id: "g", kind: "given", text: "108 张牌，每人发 7 张，翻开一张顶牌", detail: "其余作摸牌堆", stepRef: "s1", icon: "prepare" },
    { id: "p", kind: "step", text: "打出与顶牌同色或同数字/符号的牌", stepRef: "s2", icon: "card" },
    { id: "d", kind: "step", text: "没牌可出就摸一张，能出立即打", detail: "摸到的牌也不能出，就轮到下家", stepRef: "s3", icon: "draw" },
    { id: "u", kind: "decision", text: "只剩一张牌时必须喊 UNO", detail: "没喊被指出，罚摸 2 张", stepRef: "s4", icon: "warning" },
    { id: "r", kind: "result", text: "最先出完手牌者赢下该局", stepRef: "s5", icon: "result" },
  ],
  edges: [
    { id: "e1", from: "g", to: "p", label: "发牌完毕" },
    { id: "e2", from: "p", to: "d", label: "无牌可出" },
    { id: "e3", from: "d", to: "u", label: "只剩一张牌" },
    { id: "e4", from: "u", to: "r", label: "先出完手牌" },
  ],
};

export default recipeCase("flow-procedure", flowChartRecipe(), props, {
  layout: { contentFit: "fill" },
  viewport: { width: 1280, height: 900 },
  narration: "操作流程图基线",
});
