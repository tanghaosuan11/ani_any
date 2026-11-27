import type { Schema, StageContext, StageFailure } from "@aniany/contracts";
import { modelFailure, type ChatModel } from "@aniany/models";
import { repairSuffix } from "./model-call";

export type ModelExtractionResult<O> =
  | { ok: true; output: O; model: string }
  | { ok: false; failure: StageFailure };

export async function runModelExtraction<O>(
  chat: ChatModel,
  system: string,
  user: string,
  schema: Schema<O>,
  options: { signal?: AbortSignal; repair?: StageContext<unknown>["repair"] } = {}
): Promise<ModelExtractionResult<O>> {
  const repair = options.repair;
  const repairUser = repair === undefined ? user : `${user}${repairSuffix(repair.failure)}`;
  try {
    const result = await chat.generate({
      system,
      user: repairUser,
      schema,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    return { ok: true, output: result.parsed as O, model: result.model };
  } catch (err) {
    return { ok: false, failure: modelFailure(err) as StageFailure };
  }
}
