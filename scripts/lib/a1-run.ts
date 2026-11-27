import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyExplanationUnits,
  buildExplanationUnitsPrompt,
  contentPathOf,
  ExplanationUnitsFileSchema,
  explanationUnitsPromptInput,
  explanationUnitsPromptVersion,
  runModelExtraction,
  validateExplanationUnits,
} from "@aniany/authoring";
import type { FrozenBaseline } from "./director-baseline";
import { readFrozenRun, readJson } from "./frozen-run";
import { createRuntimeModels } from "./llm";

/** A1 实验编排：生成 explanation-units sidecar；不接生产 prompt、不写回 run。 */

export interface A1RunOptions {
  baseline: string;
  out: string;
  live: boolean;
  runs?: readonly string[];
  maxLengthRatio?: number;
  strictDraft?: boolean;
}

export interface A1RunRow {
  runId: string;
  question: string;
  status: "success" | "skipped" | "failed" | "dry-run";
  reason?: string;
  units?: number;
  projectable?: boolean;
  promptVersion?: string;
  maxTotalChars?: number;
  errors?: number;
}

export interface A1RunReport {
  provider?: string;
  rows: A1RunRow[];
  succeeded: number;
  skipped: number;
  failed: number;
}

export async function runA1(options: A1RunOptions): Promise<A1RunReport> {
  const manifest = readJson<FrozenBaseline>(join(options.baseline, "manifest.json"));
  if (!manifest || (manifest.schemaVersion !== "director-baseline/1" && manifest.schemaVersion !== "director-baseline/2")) {
    throw new Error(`${options.baseline} 不是 director-baseline/1 或 /2`);
  }
  if (options.maxLengthRatio !== undefined && (!Number.isFinite(options.maxLengthRatio) || options.maxLengthRatio <= 0)) {
    throw new Error("maxLengthRatio 必须是正数");
  }
  const targets = manifest.runs.filter((run) => !options.runs || options.runs.includes(run.runId));
  const models = options.live ? createRuntimeModels() : undefined;
  const rows: A1RunRow[] = [];
  let succeeded = 0;
  let skipped = 0;
  let failed = 0;

  for (const target of targets) {
    const run = readFrozenRun(options.baseline, target.runId);
    if (!run.knowledge || !run.contentModel) {
      rows.push({ runId: target.runId, question: target.question, status: "skipped", reason: "缺少 Knowledge 或 ContentModel" });
      skipped++;
      continue;
    }
    const path = contentPathOf(run.contentModel);
    if (path !== "narrative") {
      rows.push({ runId: target.runId, question: target.question, status: "skipped", reason: `${path} 路径不在 A1 范围` });
      skipped++;
      continue;
    }
    const question = run.meta?.question ?? target.question;
    const input = explanationUnitsPromptInput(question, run.knowledge);
    const draftLength = (input.draftExplanation ?? []).reduce((sum, text) => sum + text.length, 0);
    const maxTotalChars =
      options.maxLengthRatio !== undefined && draftLength > 0 ? Math.ceil(draftLength * options.maxLengthRatio) : undefined;
    const useStrict = options.strictDraft === true && draftLength > 0;
    const promptOptions = {
      ...(maxTotalChars !== undefined ? { maxTotalChars } : {}),
      ...(useStrict ? { strictDraft: true } : {}),
    };
    const promptVersion = explanationUnitsPromptVersion(promptOptions);
    const prompt = buildExplanationUnitsPrompt(input, promptOptions);
    if (!models) {
      rows.push({
        runId: target.runId,
        question,
        status: "dry-run",
        units: undefined,
        promptVersion,
        ...(maxTotalChars !== undefined ? { maxTotalChars } : {}),
      });
      continue;
    }
    const result = await runModelExtraction(models.chat, prompt.system, prompt.user, ExplanationUnitsFileSchema);
    if (!result.ok) {
      rows.push({ runId: target.runId, question, status: "failed", reason: result.failure.code });
      failed++;
      continue;
    }
    const diagnostics = validateExplanationUnits(result.output.units, run.knowledge);
    const applied = applyExplanationUnits(run.contentModel, result.output.units, run.knowledge);
    const projectionCodes = applied.ok ? [] : applied.diagnostics.map((item) => item.code);
    const dir = join(options.out, target.runId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "units.json"), `${JSON.stringify(result.output, null, 2)}\n`, "utf-8");
    writeFileSync(join(dir, "diagnostics.json"), `${JSON.stringify(diagnostics, null, 2)}\n`, "utf-8");
    writeFileSync(
      join(dir, "meta.json"),
      `${JSON.stringify(
        {
          runId: target.runId,
          question,
          provider: models.label,
          model: result.model,
          promptVersion,
          strictDraft: useStrict,
          maxLengthRatio: options.maxLengthRatio ?? null,
          draftLength,
          maxTotalChars: maxTotalChars ?? null,
          versions: target.versions,
          units: result.output.units.length,
          projectable: applied.ok,
          projectionCodes,
          ...(applied.ok
            ? {
                projection: {
                  reused: applied.projection.reused.length,
                  created: applied.projection.created.length,
                  dropped: applied.projection.dropped,
                },
              }
            : {}),
          errors: diagnostics.filter((item) => item.severity === "error").length,
        },
        null,
        2
      )}\n`,
      "utf-8"
    );
    rows.push({
      runId: target.runId,
      question,
      status: "success",
      units: result.output.units.length,
      projectable: applied.ok,
      promptVersion,
      ...(maxTotalChars !== undefined ? { maxTotalChars } : {}),
      errors: diagnostics.filter((item) => item.severity === "error").length,
    });
    if (applied.ok) succeeded++;
    else skipped++;
  }

  return { ...(models ? { provider: models.label } : {}), rows, succeeded, skipped, failed };
}
