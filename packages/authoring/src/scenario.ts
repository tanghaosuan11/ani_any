import { z } from "zod";
import {
  ContentModelSchema,
  LessonScriptSchema,
  ScenarioBundleSchema,
  ScenarioToneSchema,
  type ContentModel,
  type Diagnostic,
  type LessonScript,
  type ScenarioBundle,
  type ScenarioCanvas,
  type ScenarioCanvasStep,
  type ScenarioPanel,
  type ScenarioVisual,
  type Step,
} from "@aniany/contracts";
import { definePrompt, type ChatModel } from "@aniany/models";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { runOptionalPlan } from "./optional-plan";
import { generateDraft } from "./model-call";
import { stepsInLessonOrder } from "./lesson-order";

/**
 * scenario 阶段（可选的画面计划阶段）。
 *
 * 读内容模型的步骤事实，为值得画的步骤产出情景面板（画面里有什么 + 分批出现顺序），只被 composition 消费。
 * - 不写旁白、不写句序号：旁白只由 direction 负责，按句出现由 composition 映射；
 * - 不依赖 direction，direction 也不感知它；
 * - 可选增强：与 figure-plan 同一套规则（runOptionalPlan）：没有模型、模型失败或输出不合格 → 空 bundle + 诊断，阶段不失败；
 * - 适用范围：情节类步骤；带公式的步骤由推导板书呈现，不画情景。
 */

export interface ScenarioInput {
  contentModel: ContentModel;
  /** 可选：教学顺序；提供时按 Beat 顺序组织面板与画布步骤。 */
  lessonScript?: LessonScript;
}

export interface ScenarioCapabilities {
  /** 缺省 = 不生成（空 bundle）。 */
  model?: ChatModel;
  /** 计算类课不生成情景面板（避免把数值题画成人物 / 机构）。 */
  skipComputed?: boolean;
}

/** LLM 草稿：结构同合同面板，但引用未经校验（由 normalizePanels 校验与修复）。 */
const DraftSchema = z.object({
  panels: z.array(
    z.object({
      stepRef: z.string(),
      columns: z.array(z.object({ id: z.string(), title: z.string().optional(), entities: z.array(z.string()) })),
      entities: z.array(
        z.object({
          id: z.string(),
          kind: z.enum(["person", "institution", "document", "group"]),
          label: z.string(),
          tone: ScenarioToneSchema.optional(),
          members: z.array(ScenarioToneSchema).optional(),
        })
      ),
      tags: z.array(z.object({ id: z.string(), entity: z.string(), text: z.string(), tone: ScenarioToneSchema.optional() })).optional(),
      relations: z
        .array(z.object({ id: z.string(), from: z.string(), to: z.string(), label: z.string().optional(), tone: ScenarioToneSchema.optional(), blocked: z.boolean().optional() }))
        .optional(),
      marks: z.array(z.object({ id: z.string(), entity: z.string(), kind: z.enum(["cross", "tick"]) })).optional(),
      reveal: z.array(z.array(z.string())),
    })
  ),
});
export type ScenarioDraft = z.infer<typeof DraftSchema>;

const CanvasDraftSchema = z.object({
  canvases: z.array(
    z.object({
      id: z.string(),
      steps: z.array(z.object({ stepRef: z.string(), reveal: z.array(z.array(z.string())) })).min(1),
      columns: z.array(z.object({ id: z.string(), title: z.string().optional(), entities: z.array(z.string()) })),
      entities: z.array(
        z.object({
          id: z.string(),
          kind: z.enum(["person", "institution", "document", "group"]),
          label: z.string(),
          tone: ScenarioToneSchema.optional(),
          members: z.array(ScenarioToneSchema).optional(),
        })
      ),
      tags: z.array(z.object({ id: z.string(), entity: z.string(), text: z.string(), tone: ScenarioToneSchema.optional() })).optional(),
      relations: z
        .array(z.object({ id: z.string(), from: z.string(), to: z.string(), label: z.string().optional(), tone: ScenarioToneSchema.optional(), blocked: z.boolean().optional() }))
        .optional(),
      marks: z.array(z.object({ id: z.string(), entity: z.string(), kind: z.enum(["cross", "tick"]) })).optional(),
    })
  ),
});
type CanvasDraft = z.infer<typeof CanvasDraftSchema>;

/** 示范样例（另一道题：债权转让未通知债务人），避免模型照抄目标题。 */
const EXAMPLE = {
  input: {
    material: [
      { id: "stem", kind: "stem", text: "甲将对乙的 10 万元债权转让给丙，未通知乙。下列说法正确的是？" },
      { id: "opt-A", kind: "option", label: "A", text: "丙可以要求乙向自己付款" },
      { id: "opt-B", kind: "option", label: "B", text: "乙向甲付款仍然有效" },
    ],
    steps: [
      { id: "step-opt-A", title: "选项 A", verdict: "incorrect", subject: "A", description: "债权转让未通知债务人的，对债务人不发生效力，丙不能要求乙付款。" },
      { id: "step-opt-B", title: "选项 B", verdict: "correct", subject: "B", description: "乙未收到通知，向原债权人甲付款仍发生清偿效力。" },
    ],
  },
  output: {
    panels: [
      {
        stepRef: "step-opt-A",
        columns: [
          { id: "c1", title: "原债权人", entities: ["jia"] },
          { id: "c2", title: "受让人", entities: ["bing"] },
          { id: "c3", title: "债务人", entities: ["yi"] },
        ],
        entities: [
          { id: "jia", kind: "person", label: "甲" },
          { id: "bing", kind: "person", label: "丙" },
          { id: "yi", kind: "person", label: "乙" },
        ],
        tags: [{ id: "unaware", entity: "yi", text: "未收到通知", tone: "warn" }],
        relations: [
          { id: "transfer", from: "jia", to: "bing", label: "转让债权" },
          { id: "claim", from: "bing", to: "yi", label: "要求付款", blocked: true },
        ],
        marks: [{ id: "x", entity: "bing", kind: "cross" }],
        reveal: [["jia", "bing", "transfer"], ["yi", "unaware"], ["claim", "x"]],
      },
      {
        stepRef: "step-opt-B",
        columns: [
          { id: "c1", title: "债务人", entities: ["yi"] },
          { id: "c2", title: "原债权人", entities: ["jia"] },
        ],
        entities: [
          { id: "yi", kind: "person", label: "乙" },
          { id: "jia", kind: "person", label: "甲", tone: "success" },
        ],
        relations: [{ id: "pay", from: "yi", to: "jia", label: "付款", tone: "success" }],
        marks: [{ id: "ok", entity: "jia", kind: "tick" }],
        reveal: [["yi", "jia"], ["pay"], ["ok"]],
      },
    ],
  },
};

const SCENARIO_PROMPT = definePrompt(
  "scenario.panels",
  [
    "你是讲题动画的情景设计者：老师讲到某个步骤（如一个选项）时，会弹出一张情景图，用画面把这一步的道理讲清楚。",
    "输入是题目原文与讲解步骤（每步的讨论对象、结论性质、理由）。结论和理由已经确定，画面必须与之一致，不得改变结论、不得引入理由之外的事实。",
    "为值得画的步骤各输出一个面板（panels[].stepRef = 步骤 id）；纯粹复述、画不出东西的步骤不要输出。",
    "情景图画的是人物、机构、文书、群体之间的关系与情节；推导、计算、公式类的内容不要画（它们由推导板书呈现），不要把公式写进卡片。",
    "面板结构：",
    "- columns：2~4 列，按情节阶段或角色分组，每列不超过 3 个实体（entities 写实体 id，自上而下）。",
    "- entities.kind：person（人）/ institution（机构）/ document（文书、判决、结果）/ group（群体，如合议庭，members 写成员颜色）。不要把一句话或一条规则做成实体。",
    "- tags：挂在实体下的短状态（不超过 12 个字）；tone：neutral / primary / success / warn / error。",
    "- relations：箭头（label 不超过 6 个字）；规则不允许、做不到的事用 blocked=true（箭头被拦住）。",
    "- marks：cross（错误 / 不适用 / 撤销）、tick（正确 / 答案）。",
    "  勾叉要与这一步的结论一致：判为正确（verdict=correct）的步骤以 tick 收尾，判为错误的以 cross 收尾；",
    "  需要对比时可以同时画出被拦住的路径（叉）和允许的路径（勾），但不要只画叉来讲一个正确的选项。",
    "- reveal：分批出现的顺序（2~4 批），每批是元素 id；每个元素恰好出现一次，关系的两端先于关系。",
    "画法：限制画成被拦住的箭头；对比画成两组（如原来的 vs 新的）；两条路画成两条箭头指向同一结果；结论用勾叉。尽量少用标签写字。",
    "所有 id 在一个面板内唯一，只用字母、数字、短横线。不写坐标、尺寸、时间、旁白。只输出 JSON。",
    "",
    `示例输入：${JSON.stringify(EXAMPLE.input)}`,
    `示例输出：${JSON.stringify(EXAMPLE.output)}`,
  ].join("\n"),
  "{input}"
);

const SCENARIO_CANVAS_PROMPT = definePrompt(
  "scenario.canvases",
  [
    "你会拿到同一道题已经生成好的多个情景面板（panels）。默认把同一段讲解里的所有 panels 合并成一张稳定画布（canvas）；只有角色 / 场景完全无关时才拆成多张。",
    "一张 canvas 有一个 visual（columns / entities / tags / relations / marks）和按步骤的 steps[].reveal；visual 是整张画布的并集，早期步骤可以使用后面才出现的元素。",
    "合并必须保持元素身份稳定：同一个人 / 物体 / 列 / 关系只能有一个 id，后续步骤引用同一 id，不要改名字；列按阶段 / 角色固定。",
    "steps[] 必须覆盖所有 panel 的 stepRef，顺序与 panels 一致；reveal 写这一步新增的元素（不是累计），按 1~4 批；每个元素在整张 canvas 只出现一次；关系两端先于关系。",
    "不要把本可共用画布的步骤拆成多张；只有完全不同的角色和情节才拆开。",
    "不改变任何结论、不引入面板之外的事实，不写坐标、尺寸、时间、旁白。",
    "只输出 JSON，字段：canvases: [{ id, steps: [{ stepRef, reveal }], columns, entities, tags?, relations?, marks? }]。",
  ].join("\n"),
  "{input}"
);

/** 规范化：丢弃坏引用与重名元素、补关系端点、补漏掉的元素、丢弃指向不存在步骤的面板；每处修复记诊断。 */
export function normalizePanels(
  draft: ScenarioDraft,
  stepIds: ReadonlySet<string>,
  verdicts: ReadonlyMap<string, Step["verdict"]> = new Map()
): { panels: ScenarioPanel[]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const note = (message: string, targetRef?: string) =>
    diagnostics.push({ code: "SCENARIO_FIXED", severity: "info", message, ...(targetRef ? { targetRef } : {}) });
  const seenSteps = new Set<string>();
  const panels: ScenarioPanel[] = [];
  for (const raw of draft.panels) {
    if (!stepIds.has(raw.stepRef) || seenSteps.has(raw.stepRef)) {
      diagnostics.push({ code: "SCENARIO_STEP_UNKNOWN", severity: "warning", message: `面板指向不存在或重复的步骤 ${raw.stepRef}，已丢弃`, targetRef: raw.stepRef });
      continue;
    }
    seenSteps.add(raw.stepRef);
    const where = raw.stepRef;
    const used = new Set<string>();
    const unique = <T extends { id: string }>(items: T[] | undefined): T[] =>
      (items ?? []).filter((item) => {
        if (used.has(item.id)) {
          note(`${where}：元素 id ${item.id} 重复，后一个已丢弃`, where);
          return false;
        }
        used.add(item.id);
        return true;
      });
    const entities = unique(raw.entities).map((e) => ({
      id: e.id,
      kind: e.kind,
      label: e.label,
      ...(e.tone ? { tone: e.tone } : {}),
      ...(e.kind === "group" && e.members && e.members.length > 0 ? { members: e.members } : {}),
    }));
    if (entities.length === 0) {
      diagnostics.push({ code: "SCENARIO_EMPTY", severity: "warning", message: `${where}：面板没有实体，已丢弃`, targetRef: where });
      continue;
    }
    const entityIds = new Set(entities.map((e) => e.id));
    const keep = <T extends { id: string }>(items: T[], ok: (item: T) => boolean): T[] =>
      items.filter((item) => {
        if (ok(item)) return true;
        note(`${where}：${item.id} 引用了不存在的实体，已丢弃`, where);
        return false;
      });
    const tags = keep(unique(raw.tags), (t) => entityIds.has(t.entity));
    const relations = keep(unique(raw.relations), (r) => entityIds.has(r.from) && entityIds.has(r.to));
    let marks = keep(unique(raw.marks), (m) => entityIds.has(m.entity));
    // 勾叉不得与这一步的结论相矛盾：判为正确的步骤至少有一个勾、判为错误的至少有一个叉（同时画对比的勾叉可以）。
    // 不满足时去掉本面板的勾叉、保留画面，否则观众会把「正确」看成「错误」。
    const verdict = verdicts.get(raw.stepRef);
    const expected = verdict === "correct" ? "tick" : verdict === "incorrect" ? "cross" : undefined;
    if (expected && marks.length > 0 && !marks.some((m) => m.kind === expected)) {
      diagnostics.push({
        code: "SCENARIO_MARK_CONFLICT",
        severity: "warning",
        message: `${where}：结论为 ${verdict}，面板却只有 ${expected === "tick" ? "叉" : "勾"}，已去掉勾叉`,
        targetRef: where,
      });
      marks = [];
    }

    const placed = new Set<string>();
    const columns = (raw.columns.length > 0 ? raw.columns : [{ id: "c", entities: [] as string[] }]).map((c) => ({
      id: c.id,
      ...(c.title ? { title: c.title } : {}),
      entities: c.entities.filter((id) => {
        if (!entityIds.has(id) || placed.has(id)) {
          note(`${where}：列 ${c.id} 里的 ${id} 不存在或重复，已移除`, where);
          return false;
        }
        placed.add(id);
        return true;
      }),
    }));
    for (const e of entities) {
      if (!placed.has(e.id)) {
        columns.at(-1)!.entities.push(e.id);
        note(`${where}：实体 ${e.id} 不在任何列，放进最后一列`, where);
      }
    }
    const visual: ScenarioVisual = {
      columns,
      entities,
      ...(tags.length > 0 ? { tags } : {}),
      ...(relations.length > 0 ? { relations } : {}),
      ...(marks.length > 0 ? { marks } : {}),
    };

    // 出现顺序：关系先补两端，标签 / 勾叉先补所属实体；未知 id 忽略；漏掉的元素补到最后一批。
    const known = new Set([...entityIds, ...tags.map((t) => t.id), ...relations.map((r) => r.id), ...marks.map((m) => m.id)]);
    const needs = new Map<string, string[]>([
      ...tags.map((t): [string, string[]] => [t.id, [t.entity]]),
      ...relations.map((r): [string, string[]] => [r.id, [r.from, r.to]]),
      ...marks.map((m): [string, string[]] => [m.id, [m.entity]]),
    ]);
    const shown = new Set<string>();
    const reveal = (id: string, into: string[]) => {
      if (shown.has(id)) return;
      for (const dep of needs.get(id) ?? []) {
        if (!shown.has(dep)) {
          note(`${where}：${id} 出现前先补出 ${dep}`, where);
          reveal(dep, into);
        }
      }
      shown.add(id);
      into.push(id);
    };
    const batches = raw.reveal.map((batch) => {
      const into: string[] = [];
      for (const id of batch) {
        if (known.has(id)) reveal(id, into);
        else note(`${where}：出现顺序里的 ${id} 不存在，已忽略`, where);
      }
      return into;
    }).filter((batch) => batch.length > 0);
    if (batches.length === 0) batches.push([]);
    for (const id of known) {
      if (!shown.has(id)) {
        note(`${where}：${id} 没有安排出现顺序，补到最后一批`, where);
        reveal(id, batches.at(-1)!);
      }
    }
    panels.push({ stepRef: raw.stepRef, visual, reveal: batches });
  }
  return { panels, diagnostics };
}

export function defineScenarioStage(capabilities: ScenarioCapabilities = {}): PipelineStage<ScenarioInput, ScenarioBundle, ScenarioCapabilities> {
  const { model } = capabilities;

  return {
    id: "scenario",
    kind: "model",
    contractVersion: "1",
    implementationVersion: "5",
    dependencies: [
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
      { stageId: "lesson-script", artifactKind: "lesson-script", schemaVersion: "lesson-script/1", optional: true },
    ],
    input: z.object({ contentModel: ContentModelSchema, lessonScript: LessonScriptSchema.optional() }),
    output: ScenarioBundleSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    // 失败由阶段内部降级为空 bundle，不交给编排器重试。
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "scenario-bundle",
    artifactSchemaVersion: "scenario-bundle/1",
    cacheExtras: model ? () => ({ provider: model.id, model: model.model, promptVersion: `${SCENARIO_PROMPT.version}+${SCENARIO_CANVAS_PROMPT.version}` }) : undefined,
    bind: (ports) => ({
      contentModel: ports.deps["content-model"] as ContentModel,
      lessonScript: ports.deps["lesson-script"] as LessonScript | undefined,
    }),

    async execute(ctx, input) {
      const { contentModel } = input;
      const id = `sb-${contentHash(contentModel).slice(0, 10)}`;
      const empty = (): ScenarioBundle => ({ schemaVersion: "scenario-bundle/1", id, panels: [] });
      // 适用范围：情节类步骤。带公式的步骤由推导板书呈现，不送去画情景、也不接受它们的面板。
      const steps = stepsInLessonOrder(contentModel, input.lessonScript).filter((s) => !s.formula);
      const skipped = capabilities.skipComputed && contentModel.kind === "computed" ? "计算类课不生成情景面板" : undefined;
      return runOptionalPlan({
        prefix: "SCENARIO",
        empty,
        ...(!model ? { skip: "未注入模型，跳过情景生成" } : skipped ? { skip: skipped } : steps.length === 0 ? { skip: "没有可画情景的讲解步骤，跳过情景生成" } : {}),
        attempt: async () => {
          const { system, user } = SCENARIO_PROMPT.render({
            input: JSON.stringify({
              material: contentModel.material ?? [],
              steps: steps.map((s) => ({
                id: s.id,
                ...(s.title ? { title: s.title } : {}),
                ...(s.kind ? { kind: s.kind } : {}),
                ...(s.verdict ? { verdict: s.verdict } : {}),
                ...(s.subject ? { subject: s.subject } : {}),
                ...(s.description ? { description: s.description } : {}),
              })),
              concepts: contentModel.entities.map((e) => ({ label: e.label, ...(e.description ? { description: e.description } : {}) })),
            }),
          });
          const draft = await generateDraft<ScenarioDraft>({
            model: model!,
            system,
            user,
            schema: DraftSchema,
            temperature: 0,
            ...(ctx?.signal ? { signal: ctx.signal } : {}),
          });
          const { panels, diagnostics } = normalizePanels(draft, new Set(steps.map((s) => s.id)), new Map(steps.map((s) => [s.id, s.verdict])));
          let canvases: ScenarioCanvas[] | undefined;
          if (panels.length > 1) {
            try {
              const { system, user } = SCENARIO_CANVAS_PROMPT.render({
                input: JSON.stringify({
                  steps: steps.map((s) => ({ id: s.id, ...(s.title ? { title: s.title } : {}), ...(s.description ? { description: s.description } : {}) })),
                  panels,
                }),
              });
              const canvasDraft = await generateDraft<CanvasDraft>({
                model: model!,
                system,
                user,
                schema: CanvasDraftSchema,
                temperature: 0,
                timeoutMs: 240_000,
                ...(ctx?.signal ? { signal: ctx.signal } : {}),
              });
              const normalized = normalizeCanvases(canvasDraft, new Set(steps.map((s) => s.id)));
              canvases = normalized.canvases.length > 0 ? normalized.canvases : undefined;
              diagnostics.push(...normalized.diagnostics);
            } catch (error) {
              diagnostics.push({ code: "SCENARIO_CANVAS_FAILED", severity: "info", message: `画布合并失败，保留面板：${error instanceof Error ? error.message : String(error)}` });
            }
          }
          return { output: { ...empty(), panels, ...(canvases ? { canvases } : {}), ...(diagnostics.length > 0 ? { diagnostics } : {}) }, diagnostics };
        },
      });
    },
  };
}

/** 规范化跨步骤画布：稳定 id、列归属、出现顺序与依赖；不合格画布丢弃。 */
export function normalizeCanvases(draft: CanvasDraft, stepIds: ReadonlySet<string>): { canvases: ScenarioCanvas[]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const note = (message: string, targetRef?: string) =>
    diagnostics.push({ code: "SCENARIO_CANVAS_FIXED", severity: "info", message, ...(targetRef ? { targetRef } : {}) });
  const usedSteps = new Set<string>();
  const canvases: ScenarioCanvas[] = [];
  for (const raw of draft.canvases) {
    const where = raw.id;
    const steps = raw.steps.filter((step) => {
      if (!stepIds.has(step.stepRef) || usedSteps.has(step.stepRef)) {
        diagnostics.push({ code: "SCENARIO_CANVAS_STEP_UNKNOWN", severity: "warning", message: `${where}：步骤 ${step.stepRef} 不存在或已用于其他画布，已移除`, targetRef: step.stepRef });
        return false;
      }
      usedSteps.add(step.stepRef);
      return true;
    });
    if (steps.length < 2) {
      note(`${where}：少于两个步骤，保留 panel 回退`, where);
      for (const step of steps) usedSteps.delete(step.stepRef);
      continue;
    }
    const used = new Set<string>();
    const unique = <T extends { id: string }>(items: T[] | undefined): T[] =>
      (items ?? []).filter((item) => {
        if (used.has(item.id)) return false;
        used.add(item.id);
        return true;
      });
    const entities = unique(raw.entities).map((e) => ({
      id: e.id,
      kind: e.kind,
      label: e.label,
      ...(e.tone ? { tone: e.tone } : {}),
      ...(e.kind === "group" && e.members && e.members.length > 0 ? { members: e.members } : {}),
    }));
    if (entities.length === 0) continue;
    const entityIds = new Set(entities.map((e) => e.id));
    const keep = <T extends { id: string }>(items: T[], ok: (item: T) => boolean): T[] => items.filter((item) => ok(item));
    const tags = keep(unique(raw.tags), (t) => entityIds.has(t.entity));
    const relations = keep(unique(raw.relations), (r) => entityIds.has(r.from) && entityIds.has(r.to));
    const marks = keep(unique(raw.marks), (m) => entityIds.has(m.entity));

    const placed = new Set<string>();
    const columns = (raw.columns.length > 0 ? raw.columns : [{ id: "c", entities: [] as string[] }]).map((c) => ({
      id: c.id,
      ...(c.title ? { title: c.title } : {}),
      entities: c.entities.filter((id) => {
        if (!entityIds.has(id) || placed.has(id)) return false;
        placed.add(id);
        return true;
      }),
    }));
    for (const e of entities) if (!placed.has(e.id)) columns.at(-1)!.entities.push(e.id);
    const visual: ScenarioVisual = { columns, entities, ...(tags.length > 0 ? { tags } : {}), ...(relations.length > 0 ? { relations } : {}), ...(marks.length > 0 ? { marks } : {}) };

    const known = new Set([...entityIds, ...tags.map((t) => t.id), ...relations.map((r) => r.id), ...marks.map((m) => m.id)]);
    const needs = new Map<string, string[]>([
      ...tags.map((t): [string, string[]] => [t.id, [t.entity]]),
      ...relations.map((r): [string, string[]] => [r.id, [r.from, r.to]]),
      ...marks.map((m): [string, string[]] => [m.id, [m.entity]]),
    ]);
    const shown = new Set<string>();
    const reveal = (id: string, into: string[]) => {
      if (shown.has(id)) return;
      for (const dep of needs.get(id) ?? []) if (!shown.has(dep)) reveal(dep, into);
      shown.add(id);
      into.push(id);
    };
    const normalizedSteps: ScenarioCanvasStep[] = steps.map((step) => {
      const batches = step.reveal
        .map((batch) => {
          const into: string[] = [];
          for (const id of batch) if (known.has(id)) reveal(id, into);
          return into;
        })
        .filter((batch) => batch.length > 0);
      return { stepRef: step.stepRef, reveal: batches.length > 0 ? batches : [[]] };
    });
    for (const id of known) {
      if (!shown.has(id)) reveal(id, normalizedSteps.at(-1)!.reveal.at(-1)!);
    }
    canvases.push({ id: where, steps: normalizedSteps, visual });
  }
  return { canvases, diagnostics };
}
