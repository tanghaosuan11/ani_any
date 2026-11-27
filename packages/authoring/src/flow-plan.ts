import { z } from "zod";
import { ContentModelSchema, FLOW_ICON_IDS, FlowPlanBundleSchema, LessonScriptSchema, type ContentModel, type Diagnostic, type FlowChart, type FlowEdge, type FlowNode, type FlowPlanBundle, type LessonScript } from "@aniany/contracts";
import { definePrompt, type ChatModel } from "@aniany/models";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { runOptionalPlan } from "./optional-plan";
import { generateDraft } from "./model-call";
import { stepLabel } from "./step-labels";
import { stepsInLessonOrder } from "./lesson-order";

const FLOW_ICON_CHOICES = FLOW_ICON_IDS.join(" / ");

/**
 * flow-plan 阶段（可选的画面计划阶段）。
 *
 * 读内容模型的步骤事实，为整道题产出一张解题流程图（从已知走到答案、箭头写为什么、错误思路打叉），只被 composition 消费。
 * - 不写旁白：旁白只由 direction 负责；节点注明所属步骤，何时出现由 composition 按步骤决定；
 * - 不依赖 direction，direction 也不感知它；
 * - 可选增强：与 figure-plan / scenario 同一套规则（runOptionalPlan）：没有模型、失败或不合格 → 空 bundle + 诊断；
 * - 适用范围：有推导 / 计算的内容（计算类、或有带公式 / 推导的步骤）；纯叙述类由情景面板等呈现。
 */

export interface FlowPlanInput {
  contentModel: ContentModel;
  /** 可选：教学顺序；提供时按 Beat 顺序组织步骤与节点。 */
  lessonScript?: LessonScript;
}

export interface FlowPlanCapabilities {
  /** 缺省 = 不生成（空 bundle）。 */
  model?: ChatModel;
}

/** 主线节点上限：再多一屏放不下、字会被缩得太小，这时由推导板书呈现。 */
export const FLOW_MAX_MAIN_NODES = 8;

const DraftSchema = z.object({
  nodes: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["given", "step", "decision", "result", "wrong"]),
      text: z.string(),
      detail: z.string().optional(),
      stepRef: z.string(),
      icon: z.string().optional(),
    })
  ),
  edges: z.array(z.object({ id: z.string(), from: z.string(), to: z.string(), label: z.string().optional() })),
});
export type FlowDraft = z.infer<typeof DraftSchema>;

/** 示范样例（另一道题：竖直上抛求路程，同样有「先找转折点、再分段」的陷阱），避免模型照抄目标题。 */
const EXAMPLE = {
  input: {
    material: [{ id: "stem", kind: "stem", text: "小球以 10 m/s 的速度竖直上抛（g 取 10 m/s²），求抛出后 3 s 内小球通过的路程。" }],
    steps: [
      { id: "s-given", kind: "given" },
      { id: "s-key", kind: "assessment", verdict: "key", description: "关键条件：问的是路程而不是位移，小球会先上升再下落。" },
      { id: "s-1", kind: "derivation", description: "取向上为正，初速度 10 m/s，加速度 -10 m/s²。" },
      { id: "s-2", kind: "derivation", description: "到最高点速度为零，所用时间 t1 = v0/g = 1 s。" },
      { id: "s-3", kind: "derivation", description: "3 s 内小球先上升 1 s 再下落 2 s，路程要分两段算，不能直接用位移公式。" },
      { id: "s-4", kind: "derivation", description: "上升高度 h1 = v0²/(2g) = 5 m；下落 2 s 的高度 h2 = ½·g·t² = 20 m。" },
      { id: "s-end", kind: "conclusion", description: "路程为 5 m + 20 m = 25 m。" },
    ],
  },
  output: {
    nodes: [
      { id: "g", kind: "given", text: "初速度 10 m/s 向上，g = 10 m/s²，求 3 s 内路程", stepRef: "s-given", icon: "start" },
      { id: "q", kind: "decision", text: "3 s 内小球会不会先升后落？", stepRef: "s-key", icon: "branch" },
      { id: "w", kind: "wrong", text: "直接用位移公式算 3 s：得到位移 -15 m，不是路程", detail: "错在把位移当成路程，忽略了先上升再下落", stepRef: "s-key", icon: "warning" },
      { id: "t", kind: "step", text: "到最高点用时 t1 = v0/g = 1 s，3 s > 1 s：先升后落", stepRef: "s-2", icon: "step" },
      { id: "h", kind: "step", text: "上升 h1 = 5 m；下落 2 s：h2 = ½·10·2² = 20 m", stepRef: "s-4", icon: "step" },
      { id: "r", kind: "result", text: "路程 = 5 m + 20 m = 25 m", stepRef: "s-end", icon: "result" },
    ],
    edges: [
      { id: "e1", from: "g", to: "q", label: "问的是路程" },
      { id: "e2", from: "q", to: "w", label: "只算位移" },
      { id: "e3", from: "q", to: "t", label: "先找最高点" },
      { id: "e4", from: "t", to: "h", label: "分两段算" },
      { id: "e5", from: "h", to: "r", label: "两段相加" },
    ],
  },
};

/** 操作流程的示范样例（与目标题不同领域），避免模型把解题流程模板照搬过来。 */
const PROCEDURE_EXAMPLE = {
  input: {
    material: [{ id: "stem", kind: "stem", text: "怎么冲泡一杯手冲咖啡？" }],
    steps: [
      { id: "s1", kind: "reason", description: "准备：烧水至 92℃，称 15 g 咖啡豆并磨成中细粉。" },
      { id: "s2", kind: "reason", description: "闷蒸：注入 30 g 热水，等待 30 秒让咖啡粉排气。" },
      { id: "s3", kind: "reason", description: "注水：分两段注水到 240 g，保持水位不要漫过粉层。" },
      { id: "s4", kind: "reason", description: "完成：总时长约 2 分 30 秒，移开滤杯即可饮用。" },
    ],
  },
  output: {
    nodes: [
      { id: "g", kind: "given", text: "烧水至 92℃，咖啡豆 15 g 磨成中细粉", stepRef: "s1", icon: "prepare" },
      { id: "b", kind: "step", text: "注入 30 g 热水，闷蒸 30 秒", stepRef: "s2", icon: "step" },
      { id: "p", kind: "step", text: "分两段注水到 240 g，别漫过粉层", stepRef: "s3", icon: "draw" },
      { id: "r", kind: "result", text: "约 2 分 30 秒完成，移开滤杯", stepRef: "s4", icon: "result" },
    ],
    edges: [
      { id: "e1", from: "g", to: "b", label: "水温和粉准备好" },
      { id: "e2", from: "b", to: "p", label: "闷蒸结束" },
      { id: "e3", from: "p", to: "r", label: "水量到位" },
    ],
  },
};

const PROCEDURE_PROMPT = definePrompt(
  "flow.procedure",
  [
    "你是讲操作流程的图解设计者：把「怎么做」画成一张从上到下的流程卡片，学生关掉声音也能照着做。",
    "输入是题目原文与讲解步骤（已经确定的事实和顺序）。图必须与步骤一致，不得改变顺序、不得引入步骤之外的事实或数值。",
    "节点（nodes，按从上到下的阅读顺序排列）：",
    "- kind：given（准备 / 初始条件）/ step（一步操作）/ decision（需要判断或选择的地方）/ result（完成状态或结果）。",
    "- 不要画 wrong：操作流程没有标准错误思路时，错误分支只会误导；只有输入明确讲了错误做法才画。",
    "- text：写本题的动作与关键数值，如「注入 30 g 热水，闷蒸 30 秒」，不超过 24 个字；不写概念定义。",
    "- detail：第二行，写条件 / 结果 / 原因；可选，不超过 32 个字。",
    "- stepRef：这个节点在讲哪一步时出现（必须是输入里的步骤 id）；节点顺序要和步骤顺序一致。",
    `- icon（可选）：从 ${FLOW_ICON_CHOICES} 里选一个；拿不准就省略。`,
    "- 主线 3～7 个节点，从准备开始、到完成结束；相邻小步可以合并，但不要漏掉关键判断。",
    "边（edges）：from / to 是节点 id；主线上相邻节点各连一条；label 写顺序或条件（如「先」「摸到可出」「否则」「水量到位」），不超过 14 个字。",
    "所有 id 唯一，只用字母、数字、短横线。不写坐标、尺寸、时间轴、旁白。只输出 JSON。",
    "",
    `示例输入：${JSON.stringify(PROCEDURE_EXAMPLE.input)}`,
    `示例输出：${JSON.stringify(PROCEDURE_EXAMPLE.output)}`,
  ].join("\n"),
  "{input}"
);

const FLOW_PROMPT = definePrompt(
  "flow.chart",
  [
    "你是讲题动画的流程图设计者：为整道题画一张解题流程图，学生关掉声音只看这张图，也能读懂这道题是怎么一步步解出来的。",
    "输入是题目原文与讲解步骤（已经确定的推理与计算）。图必须与步骤一致，不得改变结论、不得引入步骤之外的事实与数值。",
    "节点（nodes，按从上到下的阅读顺序排列）：",
    "- kind：given（已知条件）/ step（一步推理或计算）/ decision（需要比较或分情况的地方，写成问句）/ result（最终答案）/ wrong（常见的错误思路）。",
    "- text：写本题的事实与数值，如「停车时间 t = 20/4 = 5 s」，不写概念定义；不超过 30 个字；公式写成纯文本（√、²、½、·），不用 LaTeX。",
    "- detail：第二行，写一句为什么 / 条件 / 错因；可选，但 wrong 节点必须写清楚错因；不超过 40 个字。",
    "- stepRef：这个节点在讲哪一步时出现（必须是输入里的步骤 id）；节点顺序要和步骤顺序一致。",
    `- icon（可选）：从 ${FLOW_ICON_CHOICES} 里选一个；拿不准就省略。`,
    "  题目条件挂在读题步骤（kind=given）上；有关键条件步骤（kind=assessment）时，陷阱的判断与错误思路挂在点出陷阱的那个关键条件上——",
    "  讲关键条件时就让学生看到这道题的坑；具体计算挂在推导步骤上。",
    "- 主线（除 wrong 外）4～7 个节点，从 given 开始、到 result 结束；不要每个步骤都画一个节点，可以把相邻的小步合并。",
    "- 题目有容易掉进去的陷阱时，用一个 wrong 节点画出错误做法和它错在哪：text 写错误做法，detail 写错因；没有把握写清错因就不要画 wrong。",
    "边（edges）：from / to 是节点 id；主线上相邻节点各连一条；label 写为什么走这一步或接下来问什么（不超过 20 个字），不要写「得到」「然后」这类空话。",
    "所有 id 唯一，只用字母、数字、短横线。不写坐标、尺寸、时间、旁白。只输出 JSON。",
    "",
    `示例输入：${JSON.stringify(EXAMPLE.input)}`,
    `示例输出：${JSON.stringify(EXAMPLE.output)}`,
  ].join("\n"),
  "{input}"
);

/**
 * 有推导步骤或带公式的步骤才画流程图（只看步骤事实；kind=computed 是模型的标注，选择题也常被标成 computed）；
 * 步骤带公式逐项变形（transform，如求解器解方程）的不画：它们有逐项变形的公式动画，比流程图更直接。
 */
export type FlowKind = "solve" | "procedure";

/** 流程图类型：公式推导 → 解题图；procedural 的理由步骤 → 操作流程图。两者都没有时不出图。 */
export function flowKind(contentModel: ContentModel): FlowKind | undefined {
  const steps = contentModel.steps ?? [];
  if (steps.some((s) => s.transform)) return undefined;
  if (steps.some((s) => s.kind === "derivation" || !!s.formula)) return "solve";
  return contentModel.kind === "procedural" && steps.filter((s) => s.kind === "reason").length >= 2 ? "procedure" : undefined;
}

export function flowApplies(contentModel: ContentModel): boolean {
  return flowKind(contentModel) !== undefined;
}

/** procedural 的确定性兜底：理由步骤短名 → 一条从上到下的流程；模型失败时仍能出图。 */
export function deterministicFlow(contentModel: ContentModel): FlowChart | undefined {
  if (contentModel.kind !== "procedural") return undefined;
  const labeled = (contentModel.steps ?? []).flatMap((step) => {
    if (step.formula || step.kind === "knowledge" || step.kind === "given" || step.kind === "conclusion") return [];
    const label = stepLabel(step);
    return label ? [{ step, label }] : [];
  });
  if (labeled.length < 2 || labeled.length > FLOW_MAX_MAIN_NODES) return undefined;
  const nodes: FlowNode[] = labeled.map(({ step, label }, index) => ({
    id: `d${index + 1}`,
    kind: index === 0 ? "given" : index === labeled.length - 1 ? "result" : "step",
    text: label,
    stepRef: step.id,
    icon: index === 0 ? "prepare" : index === labeled.length - 1 ? "result" : "step",
  }));
  const edges: FlowEdge[] = nodes.slice(1).map((node, index) => ({ id: `de${index + 1}`, from: nodes[index]!.id, to: node.id }));
  return { nodes, edges };
}

/**
 * 规范化：丢弃指向不存在步骤的节点、重名节点、两端不全或重复的边；节点按所属步骤的顺序稳定排序
 * （画面自上而下长出来，与讲解顺序一致）；主线节点太少或太多时不出图。每处修复记诊断。
 */
export function normalizeFlow(draft: FlowDraft, stepOrder: readonly string[], mode: FlowKind = "solve"): { chart?: FlowChart; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const fixed = (message: string) => diagnostics.push({ code: "FLOW_FIXED", severity: "info", message });
  const rank = new Map(stepOrder.map((id, i) => [id, i]));
  const seen = new Set<string>();
  const nodes: FlowNode[] = [];
  for (const raw of draft.nodes) {
    const text = raw.text.trim();
    if (!raw.id || seen.has(raw.id) || !text) {
      fixed(`节点 ${raw.id || "(无 id)"} 重名或没有文字，已丢弃`);
      continue;
    }
    if (!rank.has(raw.stepRef)) {
      fixed(`节点 ${raw.id} 指向不存在的步骤 ${raw.stepRef}，已丢弃`);
      continue;
    }
    const detail = raw.detail?.trim();
    const icon = raw.icon?.trim();
    const knownIcon = icon && (FLOW_ICON_IDS as readonly string[]).includes(icon) ? icon : undefined;
    if (icon && !knownIcon) fixed(`节点 ${raw.id} 的图标 ${icon} 不存在，已省略`);
    if (raw.kind === "wrong" && !detail) {
      diagnostics.push({ code: "FLOW_WRONG_NO_REASON", severity: "warning", message: `错误节点 ${raw.id} 没有写错因，已丢弃`, targetRef: raw.id });
      continue;
    }
    seen.add(raw.id);
    nodes.push({ id: raw.id, kind: raw.kind, text, ...(detail ? { detail } : {}), stepRef: raw.stepRef, ...(knownIcon ? { icon: knownIcon } : {}) });
  }
  const ordered = nodes.map((node, i) => ({ node, i })).sort((a, b) => rank.get(a.node.stepRef)! - rank.get(b.node.stepRef)! || a.i - b.i).map(({ node }) => node);
  if (ordered.some((node, i) => node !== nodes[i])) fixed("节点顺序与讲解步骤不一致，已按步骤顺序重排");

  const edgeKeys = new Set<string>();
  const edgeIds = new Set<string>();
  const edges: FlowEdge[] = [];
  for (const raw of draft.edges) {
    const key = `${raw.from}->${raw.to}`;
    if (!seen.has(raw.from) || !seen.has(raw.to) || raw.from === raw.to || edgeKeys.has(key) || !raw.id || edgeIds.has(raw.id)) {
      fixed(`边 ${raw.id || key} 两端不全、重复或重名，已丢弃`);
      continue;
    }
    edgeKeys.add(key);
    edgeIds.add(raw.id);
    const label = raw.label?.trim();
    edges.push({ id: raw.id, from: raw.from, to: raw.to, ...(label ? { label } : {}) });
  }

  const main = ordered.filter((node) => node.kind !== "wrong").length;
  if (main < 2 || main > FLOW_MAX_MAIN_NODES) {
    const fallback = mode === "procedure" ? "由情景面板 / 步骤卡片呈现" : "由推导板书呈现";
    diagnostics.push({ code: "FLOW_UNFIT", severity: "warning", message: `主线 ${main} 个节点，不在 2～${FLOW_MAX_MAIN_NODES} 之间，不出流程图（${fallback}）` });
    return { diagnostics };
  }
  return { chart: { nodes: ordered, edges }, diagnostics };
}

export function defineFlowPlanStage(capabilities: FlowPlanCapabilities = {}): PipelineStage<FlowPlanInput, FlowPlanBundle, FlowPlanCapabilities> {
  const { model } = capabilities;

  return {
    id: "flow-plan",
    kind: "model",
    contractVersion: "1",
    implementationVersion: "4",
    dependencies: [
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
      { stageId: "lesson-script", artifactKind: "lesson-script", schemaVersion: "lesson-script/1", optional: true },
    ],
    input: z.object({ contentModel: ContentModelSchema, lessonScript: LessonScriptSchema.optional() }),
    output: FlowPlanBundleSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    // 失败由阶段内部降级为空 bundle，不交给编排器重试。
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "flow-plan",
    artifactSchemaVersion: "flow-plan/1",
    cacheExtras: model
      ? () => ({ provider: model.id, model: model.model, promptVersion: `${FLOW_PROMPT.version}:${PROCEDURE_PROMPT.version}` })
      : undefined,
    bind: (ports) => ({
      contentModel: ports.deps["content-model"] as ContentModel,
      lessonScript: ports.deps["lesson-script"] as LessonScript | undefined,
    }),

    async execute(ctx, input) {
      const { contentModel } = input;
      const id = `fp-${contentHash(contentModel).slice(0, 10)}`;
      const empty = (): FlowPlanBundle => ({ schemaVersion: "flow-plan/1", id });
      const steps = stepsInLessonOrder(contentModel, input.lessonScript);
      const kind = flowKind(contentModel);
      const deterministic = kind === "procedure" ? deterministicFlow(contentModel) : undefined;
      const outcome = await runOptionalPlan({
        prefix: "FLOW",
        empty,
        ...(!model
          ? { skip: "未注入模型，跳过流程图" }
          : steps.some((s) => s.transform)
            ? { skip: "步骤带公式逐项变形（求解器），由公式动画呈现，不画流程图" }
            : !kind
              ? { skip: "没有推导 / 计算 / 操作流程，不画流程图" }
              : {}),
        attempt: async () => {
          const prompt = kind === "procedure" ? PROCEDURE_PROMPT : FLOW_PROMPT;
          const { system, user } = prompt.render({
            input: JSON.stringify({
              material: contentModel.material ?? [],
              steps: steps.map((s) => ({
                id: s.id,
                ...(s.kind ? { kind: s.kind } : {}),
                ...(s.title ? { title: s.title } : {}),
                ...(s.verdict ? { verdict: s.verdict } : {}),
                ...(s.description ? { description: s.description } : {}),
                ...(s.formula ? { formula: s.formula } : {}),
              })),
            }),
          });
          const draft = await generateDraft<FlowDraft>({
            model: model!,
            system,
            user,
            schema: DraftSchema,
            temperature: 0,
            ...(ctx?.signal ? { signal: ctx.signal } : {}),
          });
          const { chart, diagnostics } = normalizeFlow(draft, steps.map((s) => s.id), kind);
          return { output: { ...empty(), ...(chart ? { chart } : {}), ...(diagnostics.length > 0 ? { diagnostics } : {}) }, diagnostics };
        },
      });
      if (outcome.status !== "succeeded" || outcome.output.chart || !deterministic) return outcome;
      const diagnostic: Diagnostic = {
        code: "FLOW_DETERMINISTIC",
        severity: "info",
        message: "模型没有给出可用流程图，用步骤短名生成确定性流程",
      };
      const diagnostics = [...(outcome.output.diagnostics ?? []), diagnostic];
      return { status: "succeeded", output: { ...outcome.output, chart: deterministic, diagnostics }, diagnostics };
    },
  };
}
