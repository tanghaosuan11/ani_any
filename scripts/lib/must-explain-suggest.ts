import type { KnowledgePack, Schema } from "@aniany/contracts";

/** LLM 只做 must-explain 建议：输入只有题目 / claims / relations，不看生成 Step 或 A1 units。 */

export interface MustExplainSuggestion {
  claimIds: string[];
  rationale?: Record<string, string>;
}

export const MUST_EXPLAIN_PROMPT_VERSION = "must-explain/1";

export interface MustExplainPromptInput {
  question: string;
  claims: ReadonlyArray<{ id: string; text: string; verification: string }>;
  relations: ReadonlyArray<{ id: string; kind: string; fromRef: string; toRef: string }>;
}

export function mustExplainPromptInput(question: string, knowledge: KnowledgePack): MustExplainPromptInput {
  return {
    question,
    claims: knowledge.claims.map((claim) => ({ id: claim.id, text: claim.text, verification: claim.verification })),
    relations: knowledge.relations.map((relation) => ({
      id: relation.id,
      kind: relation.kind,
      fromRef: relation.fromRef,
      toRef: relation.toRef,
    })),
  };
}

export function buildMustExplainPrompt(input: MustExplainPromptInput): { system: string; user: string } {
  const system = [
    "你是内容评审助手，只负责选出「正确讲解必须覆盖」的主张。",
    "只根据题目、claims 和 relations 判断；不要看任何已生成 Step、explanation 或解释单元，避免被生成结果带偏。",
    "选 1–4 个 claim id：优先回答所必需的原因、条件、关键结论；背景装饰不选。",
    "只输出 JSON：{\"claimIds\":[\"c1\",\"c2\"],\"rationale\":{\"c1\":\"为什么必须覆盖\"}}。",
    "claimIds 只能来自输入 claims；不确定就不要选。",
  ].join("\n");
  return { system, user: JSON.stringify(input) };
}

export const MustExplainSuggestionSchema: Schema<MustExplainSuggestion> = {
  parse(input: unknown): MustExplainSuggestion {
    const value = input as { claimIds?: unknown; rationale?: unknown };
    if (!Array.isArray(value?.claimIds) || value.claimIds.some((id) => typeof id !== "string")) {
      throw new Error("must-explain 建议缺少 string[] claimIds");
    }
    const rationale: Record<string, string> = {};
    if (value.rationale && typeof value.rationale === "object") {
      for (const [key, text] of Object.entries(value.rationale)) {
        if (typeof text === "string") rationale[key] = text;
      }
    }
    return { claimIds: [...new Set(value.claimIds as string[])], ...(Object.keys(rationale).length > 0 ? { rationale } : {}) };
  },
};

export function validateSuggestion(
  suggestion: MustExplainSuggestion,
  claimIds: ReadonlySet<string>
): { claimIds: string[]; rationale: Record<string, string>; dropped: string[] } {
  const dropped = suggestion.claimIds.filter((id) => !claimIds.has(id));
  const kept = [...new Set(suggestion.claimIds.filter((id) => claimIds.has(id)))].slice(0, 4);
  const rationale: Record<string, string> = {};
  for (const id of kept) {
    const text = suggestion.rationale?.[id];
    if (text) rationale[id] = text;
  }
  return { claimIds: kept, rationale, dropped };
}
