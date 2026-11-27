import type { StageContext, StageFailure, StageOutcome } from "@aniany/contracts";
import type { StageInputPorts, StageNode } from "./types";

/**
 * 错误码（失败语义）。
 * 前缀约定见 contracts 的 ERROR_CODE_PREFIXES，这里只固化执行器会用到的具体码。
 */
export const ERROR_CODES = {
  MODEL_TRANSIENT: "MODEL_TRANSIENT",
  MODEL_CONTRACT: "MODEL_CONTRACT",
  CONTRACT_INPUT_INVALID: "CONTRACT_INPUT_INVALID",
  CONTRACT_OUTPUT_INVALID: "CONTRACT_OUTPUT_INVALID",
  CONTRACT_UNKNOWN_DEPENDENCY: "CONTRACT_UNKNOWN_DEPENDENCY",
  CONTRACT_VERSION_MISMATCH: "CONTRACT_VERSION_MISMATCH",
  CONTRACT_CYCLE: "CONTRACT_CYCLE",
  RESUME_MISMATCH: "RESUME_MISMATCH",
  RESUME_NOT_FOUND: "RESUME_NOT_FOUND",
  CANCELLED: "CANCELLED",
  BUDGET_EXCEEDED: "BUDGET_EXCEEDED",
  STORAGE_WRITE_FAILED: "STORAGE_WRITE_FAILED",
  INTERNAL: "INTERNAL",
} as const;

/** 修复次数上限（MODEL_CONTRACT 一次 repair 后失败）。 */
const MAX_REPAIRS = 1;

export interface RunStageInput {
  stage: StageNode;
  ports: StageInputPorts;
  ctx: StageContext<unknown>;
  signal?: AbortSignal;
}

export interface RunStageResult {
  outcome: StageOutcome<unknown>;
  attempts: number;
  repairs: number;
}

function contractFailure(code: string, err: unknown): StageFailure {
  return {
    code,
    message: err instanceof Error ? err.message : String(err),
    retryable: false,
  };
}

function shouldRetry(stage: StageNode, failure: StageFailure): boolean {
  return failure.retryable || stage.failure.retryableCodes.includes(failure.code);
}

function shouldRepair(stage: StageNode, failure: StageFailure): boolean {
  return (
    stage.kind === "model" &&
    stage.failure.repair === "bounded" &&
    failure.code === ERROR_CODES.MODEL_CONTRACT
  );
}

/**
 * 执行单个阶段：端口绑定 → 输入校验 → execute（含 retry/repair）→ 输出校验。
 * 业务上的不合格结果走输出合同；这里只处理「没产出合格结构」。
 * 只有声明了 maxAttempts / repair 的阶段在这里重试，可选增强阶段由 runOptionalPlan 重试与降级。
 */
export async function runStage({ stage, ports, ctx, signal }: RunStageInput): Promise<RunStageResult> {
  let input: unknown;
  try {
    input = stage.input.parse(stage.bind(ports));
  } catch (err) {
    return {
      outcome: { status: "failed", failure: contractFailure(ERROR_CODES.CONTRACT_INPUT_INVALID, err) },
      attempts: 0,
      repairs: 0,
    };
  }

  const maxAttempts = Math.max(1, stage.failure.maxAttempts);
  let attempts = 0;
  let repairs = 0;
  let attemptCtx = ctx;

  for (;;) {
    if (signal?.aborted) {
      return {
        outcome: {
          status: "failed",
          failure: { code: ERROR_CODES.CANCELLED, message: "run cancelled", retryable: false },
        },
        attempts,
        repairs,
      };
    }

    attempts++;
    let outcome: StageOutcome<unknown>;
    try {
      outcome = await stage.execute(attemptCtx, input);
    } catch (err) {
      // 阶段实现抛出的非结构化异常：按错误自带的 code 分类，未知归 INTERNAL。
      const code =
        typeof (err as { code?: unknown }).code === "string"
          ? ((err as { code: string }).code)
          : ERROR_CODES.INTERNAL;
      const failure: StageFailure = {
        code,
        message: err instanceof Error ? err.message : String(err),
        retryable: code === ERROR_CODES.MODEL_TRANSIENT,
        details: {
          errorName: err instanceof Error ? err.name : typeof err,
          ...(err instanceof Error && err.stack ? { stack: err.stack } : {}),
        },
      };
      if (shouldRetry(stage, failure) && attempts < maxAttempts) continue;
      return { outcome: { status: "failed", failure }, attempts, repairs };
    }

    if (outcome.status === "succeeded") {
      try {
        const output = stage.output.parse(outcome.output);
        return { outcome: { status: "succeeded", output, diagnostics: outcome.diagnostics }, attempts, repairs };
      } catch (err) {
        return {
          outcome: { status: "failed", failure: contractFailure(ERROR_CODES.CONTRACT_OUTPUT_INVALID, err) },
          attempts,
          repairs,
        };
      }
    }

    const failure = outcome.failure;
    if (shouldRetry(stage, failure) && attempts < maxAttempts) continue;
    if (shouldRepair(stage, failure) && repairs < MAX_REPAIRS) {
      repairs++;
      attemptCtx = { ...ctx, repair: { failure, attempt: repairs } };
      continue;
    }
    return { outcome: { status: "failed", failure }, attempts, repairs };
  }
}
