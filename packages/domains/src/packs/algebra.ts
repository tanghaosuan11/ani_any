import { z } from "zod";
import { defaultLayoutPolicy } from "@aniany/core";
import type { DirectionPolicy, DomainPack, SemanticSolution } from "@aniany/contracts";

/**
 * 代数 DomainPack。
 *
 * 新增学科只实现 DomainPack，不改 Orchestrator / compile / runtime。
 * v1 只支持一元一次方程 ax + b = c 的确定性求解。
 * direction 策略声明式注入：解方程走 introduce → develop → verify 弧线，
 * 推导类步骤按句内分句拆成多个 beat（Step ≠ Beat 多对多）。
 */

export interface AlgebraLesson {
  roots: number[];
  solved: boolean;
}

export const AlgebraLessonSchema = z.object({
  roots: z.array(z.number()),
  solved: z.boolean(),
});

/**
 * 解析并求解形如 "2x + 3 = 7" 的一元一次方程。
 * 纯函数、确定性（相同输入产出相同结果）。
 */
const ax = (a: number): string => (a === 1 ? "x" : `${a}x`);

export function solveLinearEquation(question: string): SemanticSolution {
  const withB = question.match(/(\d+)?\s*x\s*([+-])\s*(\d+)\s*=\s*(\d+)/);
  if (withB) {
    const a = withB[1] ? Number.parseInt(withB[1], 10) : 1;
    const sign = withB[2]!;
    const b = Number.parseInt(withB[3]!, 10);
    const c = Number.parseInt(withB[4]!, 10);
    const rhs = sign === "+" ? c - b : c + b;
    const x = rhs / a;
    const flip = sign === "+" ? "-" : "+";
    const original = `${ax(a)} ${sign} ${b} = ${c}`;
    return {
      payload: { roots: [x], solved: true } satisfies AlgebraLesson,
      steps: [
        {
          title: "观察",
          description: `原方程：${original}`,
          formula: original,
        },
        {
          title: "移项",
          description: sign === "+" ? `两边同时减去 ${b}` : `两边同时加上 ${b}`,
          formula: sign === "+" ? `${ax(a)} = ${c} - ${b}` : `${ax(a)} = ${c} + ${b}`,
          transform: {
            mapping: [
              { from: ax(a), to: ax(a), kind: "same" },
              { from: `${sign}${b}`, to: `${flip}${b}`, kind: "sign-flip" },
              { from: `${c}`, to: `${c}`, kind: "same" },
            ],
          },
        },
        {
          title: "化简",
          description: `合并得到 ${ax(a)} = ${rhs}`,
          formula: `${ax(a)} = ${rhs}`,
          transform: {
            mapping: [
              { from: ax(a), to: ax(a), kind: "same" },
              { from: `${c}`, to: `${rhs}`, kind: "combine" },
              { from: `${flip}${b}`, to: "", kind: "vanished" },
            ],
          },
        },
        {
          title: "求解",
          description: `两边同时除以 ${a}`,
          formula: `x = ${x}`,
          transform: {
            mapping: [
              { from: ax(a), to: "x", kind: "divide" },
              { from: `${rhs}`, to: `${x}`, kind: "divide" },
            ],
          },
        },
      ],
    };
  }

  const plain = question.match(/(\d+)?\s*x\s*=\s*(\d+)/);
  if (plain) {
    const a = plain[1] ? Number.parseInt(plain[1], 10) : 1;
    const c = Number.parseInt(plain[2]!, 10);
    const x = c / a;
    return {
      payload: { roots: [x], solved: true } satisfies AlgebraLesson,
      steps: [
        {
          title: "观察",
          description: `原方程：${ax(a)} = ${c}`,
          formula: `${ax(a)} = ${c}`,
        },
        {
          title: "求解",
          description: `x = ${x}`,
          formula: `x = ${x}`,
          transform: {
            mapping: [
              { from: ax(a), to: "x", kind: "divide" },
              { from: `${c}`, to: `${x}`, kind: "divide" },
            ],
          },
        },
      ],
    };
  }

  return {
    payload: { roots: [], solved: false } satisfies AlgebraLesson,
    steps: [],
  };
}

/** 代数讲解策略：解方程 = introduce → develop → verify；推导步骤拆多 beat。 */
export const algebraDirectionPolicy: DirectionPolicy = {
  id: "algebra.direction",
  version: "1",
  arcs: { solve: ["introduce", "develop", "verify"] },
  // 只拆求解器的公式变形步骤（它们带 transform）；通用题里含「合并」等字样的理由不受影响。
  beatSplitRules: [{ match: "移项|两边同时|合并", mode: "clauses", transformOnly: true }],
};

export const algebraDomainPack: DomainPack = {
  id: "algebra",
  version: "1",
  semantic: { id: "algebra.solver.linear", version: "1", solve: solveLinearEquation },
  direction: algebraDirectionPolicy,
  composition: {
    id: "algebra.composition",
    version: "1",
    // 沿用通用默认：计算类公式推导走板书（derivation）；非公式讲解（如法律/文字题）走 flow 累积。
    layout: { ...defaultLayoutPolicy, id: "algebra.layout", version: "1" },
  },
};
