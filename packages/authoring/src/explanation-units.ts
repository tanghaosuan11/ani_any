import { z } from "zod";
import {
  ExplanationRoleSchema,
  ExplanationUnitSchema,
  type ContentModel,
  type Diagnostic,
  type ExplanationRole,
  type KnowledgePack,
  type Step,
} from "@aniany/contracts";
import { contentPathOf } from "./content-validation";

/** A1/A2 实验 sidecar；ExplanationUnit 已是 Knowledge 可选字段。 */

export { ExplanationRoleSchema, ExplanationUnitSchema };
export type { ExplanationRole };
export type ExplanationUnit = z.input<typeof ExplanationUnitSchema>;

export const ExplanationUnitsFileSchema = z.object({
  schemaVersion: z.literal("explanation-units/1"),
  units: z.array(ExplanationUnitSchema).min(1),
});
export type ExplanationUnitsFile = z.infer<typeof ExplanationUnitsFileSchema>;

/** A1 实验 prompt：把已有 Knowledge 组织成有序解释单元；不写回 KnowledgePack。 */
export interface ExplanationUnitsPromptInput {
  question: string;
  claims: ReadonlyArray<{ id: string; text: string; verification: string }>;
  relations: ReadonlyArray<{ id: string; kind: string; fromRef: string; toRef: string }>;
  draftExplanation?: readonly string[];
  draftExplanationClaimRefs?: ReadonlyArray<readonly string[]>;
}

export const EXPLANATION_UNITS_PROMPT_VERSION = "a1/1";
export const EXPLANATION_UNITS_LENGTH_PROMPT_VERSION = "a1/2";

export interface ExplanationUnitsPromptOptions {
  /** 所有 unit.text 的总字符预算；设置后使用 a1/2 prompt。 */
  maxTotalChars?: number;
  /** 以 draftExplanation 为底稿，只做合并/拆分与补引用；设置后使用 a1/4 prompt。 */
  strictDraft?: boolean;
}

export const EXPLANATION_UNITS_STRICT_PROMPT_VERSION = "a1/4";

export function explanationUnitsPromptVersion(options: ExplanationUnitsPromptOptions = {}): string {
  if (options.strictDraft) return EXPLANATION_UNITS_STRICT_PROMPT_VERSION;
  return options.maxTotalChars === undefined ? EXPLANATION_UNITS_PROMPT_VERSION : EXPLANATION_UNITS_LENGTH_PROMPT_VERSION;
}

export function explanationUnitsPromptInput(question: string, knowledge: KnowledgePack): ExplanationUnitsPromptInput {
  return {
    question,
    claims: knowledge.claims.map((claim) => ({ id: claim.id, text: claim.text, verification: claim.verification })),
    relations: knowledge.relations.map((relation) => ({
      id: relation.id,
      kind: relation.kind,
      fromRef: relation.fromRef,
      toRef: relation.toRef,
    })),
    ...(knowledge.conclusion?.explanation && knowledge.conclusion.explanation.length > 0
      ? { draftExplanation: knowledge.conclusion.explanation }
      : {}),
    ...(knowledge.conclusion?.explanationClaimRefs && knowledge.conclusion.explanationClaimRefs.length > 0
      ? { draftExplanationClaimRefs: knowledge.conclusion.explanationClaimRefs }
      : {}),
  };
}

export function buildExplanationUnitsPrompt(
  input: ExplanationUnitsPromptInput,
  options: ExplanationUnitsPromptOptions = {}
): { system: string; user: string } {
  const system = [
    "你是讲解组织器。根据题目、主张、关系和现有解释，输出有序、可直接教学的 explanationUnits。",
    "只输出 JSON：{\"schemaVersion\":\"explanation-units/1\",\"units\":[{\"id\":\"u1\",\"text\":\"…\",\"claimRefs\":[],\"relationRefs\":[],\"role\":\"mechanism\"}]}。",
    "- 按教学顺序排列：先定义/机制，再例子/证据/反例，最后结论；不要机械复述主张列表。",
    "- id 用 u1、u2…；text 是一条完整、可朗读的讲解句，不写画法、颜色、布局或组件。",
    "- claimRefs / relationRefs 只能引用输入里给出的 id；没有依据就给空数组，不编造。",
    "- role 可选：definition / mechanism / example / evidence / counterexample / conclusion；不确定就省略。",
    "- 不新增输入之外的事实；不把 unverified 写成确定结论。",
    ...(options.strictDraft && (input.draftExplanation?.length ?? 0) > 0
      ? [
          "- 以 draftExplanation 为底稿：保留原有句子和顺序，只允许合并相邻句或拆分过长句。",
          "- 不要新增开场白、元叙述、总结套话；每条 text 尽量沿用原文措辞。",
          "- unit 数不超过 draftExplanation 条数 + 1；只补 claimRefs / relationRefs，不改事实。",
          "- 若输入有 draftExplanationClaimRefs，每个 unit 的 claimRefs 必须包含它所覆盖的 draft 行的全部 claim id；合并多行取并集，不得丢依据。",
        ]
      : []),
    ...(options.maxTotalChars !== undefined
      ? [`- 所有 text 的总字符数不超过 ${options.maxTotalChars}；优先压缩措辞，不删依据。`]
      : []),
  ].join("\n");
  return { system, user: JSON.stringify(input) };
}

function issue(code: string, severity: Diagnostic["severity"], message: string, targetRef?: string): Diagnostic {
  return { code, severity, message, ...(targetRef ? { targetRef } : {}) };
}

/** 校验实验 units 的引用与 id；role 只做观察，不参与投影。 */
export function validateExplanationUnits(units: readonly ExplanationUnit[], knowledge: KnowledgePack): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const claimIds = new Set(knowledge.claims.map((claim) => claim.id));
  const relationIds = new Set(knowledge.relations.map((relation) => relation.id));
  const seen = new Set<string>();
  for (const unit of units) {
    if (seen.has(unit.id)) diagnostics.push(issue("UNIT_DUPLICATE_ID", "error", `解释单元 id 重复：${unit.id}`, unit.id));
    seen.add(unit.id);
    for (const claimId of unit.claimRefs ?? []) {
      if (!claimIds.has(claimId)) diagnostics.push(issue("UNIT_UNKNOWN_CLAIM", "error", `解释单元 ${unit.id} 引用不存在的主张：${claimId}`, unit.id));
    }
    for (const relationId of unit.relationRefs ?? []) {
      if (!relationIds.has(relationId)) diagnostics.push(issue("UNIT_UNKNOWN_RELATION", "error", `解释单元 ${unit.id} 引用不存在的关系：${relationId}`, unit.id));
    }
  }
  return diagnostics;
}

/** 检查 units 是否保留了 draftExplanationClaimRefs 的全部 claim 依据。 */
export function draftRefCoverage(
  units: readonly ExplanationUnit[],
  draftRefs: ReadonlyArray<readonly string[]>
): { covered: string[]; missing: string[] } {
  const used = new Set(units.flatMap((unit) => unit.claimRefs ?? []));
  const all = [...new Set(draftRefs.flat())];
  return { covered: all.filter((id) => used.has(id)), missing: all.filter((id) => !used.has(id)) };
}

/** 投影成现有 reason Step；空 base 时按 step-reason-N 新建。 */
export function stepsFromExplanationUnits(units: readonly ExplanationUnit[]): Step[] {
  return projectExplanationUnits([], units).steps;
}

export interface ExplanationProjection {
  steps: Step[];
  /** 复用原 reason Step id 的单元数。 */
  reused: string[];
  /** 新增 reason Step id。 */
  created: string[];
  /** 未被 units 覆盖、会被丢弃的原 reason Step id。 */
  dropped: string[];
  notes: string[];
}

/**
 * A2 投影：优先复用原 reason Step 的 id，保住 Scenario / Flow 对 Step 的引用；
 * 按 claimRefs 重叠度匹配，匹配不到再按原顺序；多出的单元用空闲的 step-reason-N。
 */
export function projectExplanationUnits(baseSteps: readonly Step[], units: readonly ExplanationUnit[]): ExplanationProjection {
  const originalReasons = baseSteps.filter((step) => step.kind === "reason");
  const pool = [...originalReasons];
  const usedIds = new Set(baseSteps.map((step) => step.id));
  const reused: string[] = [];
  const created: string[] = [];
  const notes: string[] = [];

  const steps = units.map((unit) => {
    const refs = new Set(unit.claimRefs ?? []);
    let bestIndex = -1;
    let bestScore = 0;
    pool.forEach((step, index) => {
      const score = (step.claimRefs ?? []).filter((id) => refs.has(id)).length;
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    });
    if (bestIndex === -1 && pool.length > 0) bestIndex = 0;
    const original = bestIndex >= 0 ? pool.splice(bestIndex, 1)[0] : undefined;
    let id: string;
    if (original) {
      id = original.id;
      reused.push(id);
    } else {
      let index = 1;
      while (usedIds.has(`step-reason-${index}`)) index++;
      id = `step-reason-${index}`;
      usedIds.add(id);
      created.push(id);
    }
    return {
      ...(original ?? {}),
      id,
      kind: "reason" as const,
      description: unit.text,
      claimRefs: [...refs],
      ...((unit.relationRefs?.length ?? 0) > 0 ? { relationRefs: [...new Set(unit.relationRefs)] } : {}),
    };
  });

  const dropped = pool.map((step) => step.id);
  if (dropped.length > 0) notes.push(`丢弃未覆盖的 reason Step：${dropped.join(", ")}`);
  return { steps, reused, created, dropped, notes };
}

export type ApplyUnitsResult =
  | { ok: true; model: ContentModel; diagnostics: Diagnostic[]; projection: ExplanationProjection }
  | { ok: false; diagnostics: Diagnostic[] };

/**
 * A2：用实验 units 替换 ContentModel 的 reason Steps，其余 Step（given/assessment/
 * knowledge/conclusion）保持原顺序和内容。只允许 narrative/procedural 路径。
 */
export function applyExplanationUnits(
  model: ContentModel,
  units: readonly ExplanationUnit[],
  knowledge: KnowledgePack
): ApplyUnitsResult {
  const diagnostics = validateExplanationUnits(units, knowledge);
  if (diagnostics.some((item) => item.severity === "error")) return { ok: false, diagnostics };
  if (contentPathOf(model) !== "narrative") {
    return {
      ok: false,
      diagnostics: [
        issue(
          "UNIT_PATH_UNSUPPORTED",
          "error",
          `只有 narrative/procedural（非 choice/solver/derivation）路径可投影解释单元，当前是 ${contentPathOf(model)}`
        ),
      ],
    };
  }
  const steps = model.steps ?? [];
  const firstReason = steps.findIndex((step) => step.kind === "reason");
  const conclusion = steps.findIndex((step) => step.kind === "conclusion");
  const rest = steps.filter((step) => step.kind !== "reason");
  const anchor = firstReason !== -1 ? firstReason : conclusion !== -1 ? conclusion : rest.length;
  const insertAt = Math.min(anchor, rest.length);
  const projection = projectExplanationUnits(steps, units);
  const projected = [...rest.slice(0, insertAt), ...projection.steps, ...rest.slice(insertAt)];
  return { ok: true, model: { ...model, steps: projected }, diagnostics, projection };
}
