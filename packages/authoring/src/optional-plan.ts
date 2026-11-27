import type { Diagnostic, StageOutcome } from "@aniany/contracts";
import { modelFailure } from "@aniany/models";

/**
 * 可选增强阶段（画面计划 figure-plan / scenario；推导 derivation）的公共流程，同一套规则：
 * - 跳过（没有模型 / 不适用）→ 空产物 + info 诊断；
 * - 调用：瞬时错误（网络等）重试一次；仍失败或输出不合格（attempt 抛错）→ 空产物 + warning 诊断；
 * - 阶段永远不失败：可选增强不能阻断讲解（需要「必须有图」的领域在装配层的 validate 里给出明确错误）。
 *
 * 重试责任：本函数是可选阶段唯一的传输层重试者；这些阶段的 failure 必须是
 * maxAttempts: 1、retryableCodes: []，executor 不再重试（否则会双重重试）。
 */
export async function runOptionalPlan<T extends { diagnostics?: Diagnostic[] }>(opts: {
  /** 诊断码前缀，如 FIGURE_PLAN / SCENARIO。 */
  prefix: string;
  /** 空计划（不含诊断）。 */
  empty: () => T;
  /** 有值 = 跳过，值是原因。 */
  skip?: string;
  /** 生成计划；抛错 = 失败或不合格。 */
  attempt: () => Promise<{ output: T; diagnostics: Diagnostic[] }>;
}): Promise<StageOutcome<T>> {
  const degrade = (diagnostic: Diagnostic): StageOutcome<T> => ({
    status: "succeeded",
    output: { ...opts.empty(), diagnostics: [diagnostic] },
    diagnostics: [diagnostic],
  });
  if (opts.skip) return degrade({ code: `${opts.prefix}_SKIPPED`, severity: "info", message: opts.skip });
  for (let attempt = 0; ; attempt++) {
    try {
      const { output, diagnostics } = await opts.attempt();
      return { status: "succeeded", output, diagnostics };
    } catch (err) {
      // 取消不是“可选增强失败”：不要把运行取消吞成空计划。
      const failure = modelFailure(err);
      if (failure.code === "CANCELLED") {
        return { status: "failed", failure: { code: failure.code, message: failure.message, retryable: false } };
      }
      if (failure.code === "MODEL_TRANSIENT" && attempt === 0) continue;
      return degrade({
        code: `${opts.prefix}_MODEL_FAILED`,
        severity: "warning",
        message: `可选增强未生成，按没有它讲解：${failure.message}`,
      });
    }
  }
}
