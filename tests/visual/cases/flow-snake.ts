import { flowChartRecipe, type FlowChartProps } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const props: FlowChartProps = {
  orientation: "snake",
  mode: "procedure",
  nodes: [
    { id: "n1", kind: "given", text: "准备：预热设备并检查滤纸", detail: "工具就位后再开始计时", stepRef: "s1" },
    { id: "n2", kind: "step", text: "取 15 g 粉，研磨至中细颗粒", detail: "粉水比按 1:16 控制", stepRef: "s2" },
    { id: "n3", kind: "step", text: "拍平粉层，注水闷蒸 30 秒", detail: "让二氧化碳先排出", stepRef: "s3" },
    { id: "n4", kind: "step", text: "分 2–3 段绕圈注水至总量", detail: "水位不要超过滤杯边缘", stepRef: "s4" },
    { id: "n5", kind: "decision", text: "总时间到 2:00–2:30 了吗？", detail: "到点就停止注水", stepRef: "s5" },
    { id: "n6", kind: "result", text: "移走滤杯，摇匀后饮用", detail: "按口味调整研磨和水温", stepRef: "s6" },
  ],
  edges: [
    { id: "e1", from: "n1", to: "n2", label: "水温就绪" },
    { id: "e2", from: "n2", to: "n3", label: "粉量与研磨到位" },
    { id: "e3", from: "n3", to: "n4", label: "闷蒸结束" },
    { id: "e4", from: "n4", to: "n5", label: "注水完成" },
    { id: "e5", from: "n5", to: "n6", label: "到点移杯" },
  ],
};

export default recipeCase("flow-snake", flowChartRecipe(), props, {
  layout: { contentFit: "fill" },
  viewport: { width: 1280, height: 900 },
  narration: "流程图蛇形基线",
});
