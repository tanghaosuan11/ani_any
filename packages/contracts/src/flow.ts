import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";

/**
 * 解题 / 操作流程图（flow-plan 阶段 → composition）。
 *
 * 一张图讲清整道题的推理或操作顺序：从已知 / 准备出发、一步一步走到答案 / 完成，
 * 箭头上写「为什么走这一步」或执行条件；解题图还可以画出常见的错误思路并打叉。
 * 不含坐标、尺寸、时间、旁白：摆放由组件、何时出现由 composition 按步骤决定、旁白仍由 direction 负责。
 */

/** 图的语气：解题（已知→计算→结论）或操作流程（准备→步骤→完成）。只影响图例与文案，不改变节点合同。 */
export const FlowChartModeSchema = z.enum(["solve", "procedure"]);
export type FlowChartMode = z.infer<typeof FlowChartModeSchema>;

/** 节点类型：已知 / 计算（一步推理或计算）/ 判断（要比较或分情况）/ 结论 / 错误思路（画出来再打叉）。 */
export const FlowNodeKindSchema = z.enum(["given", "step", "decision", "result", "wrong"]);
export type FlowNodeKind = z.infer<typeof FlowNodeKindSchema>;

/** 流程图节点可选的通用图标 id；路径美术由组件资产提供，合同只约束词汇。 */
export const FLOW_ICON_IDS = [
  "start",
  "prepare",
  "step",
  "branch",
  "result",
  "warning",
  "check",
  "plus",
  "repeat",
  "skip",
  "draw",
  "card",
] as const;
export type FlowIconId = (typeof FLOW_ICON_IDS)[number];

export const FlowNodeSchema = z.object({
  id: z.string().min(1),
  kind: FlowNodeKindSchema,
  /** 本题的事实与数值（如「t停 = v0/|a| = 20/4 = 5 s」），纯文本，不用 LaTeX。 */
  text: z.string().min(1),
  /** 第二行：一句为什么 / 条件 / 错因；错误节点必须有。 */
  detail: z.string().min(1).optional(),
  /** 讲到哪个内容步骤时出现（ContentModel.steps[].id）。 */
  stepRef: z.string().min(1),
  /** 通用图标 id；可选，未知 id 由生产者丢弃。 */
  icon: z.string().min(1).optional(),
});
export type FlowNode = z.infer<typeof FlowNodeSchema>;

export const FlowEdgeSchema = z.object({
  id: z.string().min(1),
  from: z.string(),
  to: z.string(),
  /** 为什么走这一步 / 接下来问什么（如「车什么时候停？」）；可省略。 */
  label: z.string().optional(),
});
export type FlowEdge = z.infer<typeof FlowEdgeSchema>;

/** 流程图（流程图组件的 props）：主线节点按阅读顺序排列，错误思路挂在它的来源节点旁边。 */
export const FlowChartSchema = z.object({
  nodes: z.array(FlowNodeSchema).min(2),
  edges: z.array(FlowEdgeSchema),
});
export type FlowChart = z.infer<typeof FlowChartSchema>;

export const FlowPlanBundleSchema = z.object({
  schemaVersion: z.literal("flow-plan/1"),
  id: z.string().min(1),
  /** 整道题一张图；没有（模型未注入 / 失败 / 不适用）时为 undefined。 */
  chart: FlowChartSchema.optional(),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
export type FlowPlanBundle = z.infer<typeof FlowPlanBundleSchema>;

/* ---- FlowMaterial：Scene Staging 的物料合同 ---- */

/** 节点顺序不再承载语义；主线顺序由 mainPath 表达。 */
export const FlowMaterialNodeSchema = FlowNodeSchema.extend({
  /** 如果物料在 Lesson Script 之后生成，可指向具体 Beat。 */
  beatRef: z.string().min(1).optional(),
});
export type FlowMaterialNode = z.infer<typeof FlowMaterialNodeSchema>;

export const FlowMaterialChartSchema = FlowChartSchema.extend({
  mode: FlowChartModeSchema,
  nodes: z.array(FlowMaterialNodeSchema).min(2),
  /** 主线节点顺序（不含 wrong）；是语义顺序，不是动画顺序。 */
  mainPath: z.array(z.string().min(1)).min(2),
}).superRefine((chart, ctx) => {
  const ids = new Set(chart.nodes.map((node) => node.id));
  for (const id of chart.mainPath) {
    if (!ids.has(id)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `mainPath 引用了不存在的节点：${id}` });
  }
});
export type FlowMaterialChart = z.infer<typeof FlowMaterialChartSchema>;

export const FlowMaterialSchema = z.object({
  schemaVersion: z.literal("flow-plan/2"),
  id: z.string().min(1),
  chart: FlowMaterialChartSchema.optional(),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
export type FlowMaterial = z.infer<typeof FlowMaterialSchema>;

/**
 * 流程图组件的子部件命名约定：组件按它暴露子部件，composition 按它寻址。
 * 节点 n-<id>、边 a-<id>（含箭头与边上的字）、错误思路的叉 x-<id>。
 */
export const FLOW_PART_PREFIX = { node: "n-", edge: "a-", cross: "x-" } as const;

export const flowNodePart = (id: string) => `${FLOW_PART_PREFIX.node}${id}`;
export const flowEdgePart = (id: string) => `${FLOW_PART_PREFIX.edge}${id}`;
export const flowCrossPart = (id: string) => `${FLOW_PART_PREFIX.cross}${id}`;
