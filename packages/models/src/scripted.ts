import type { Schema } from "@aniany/contracts";
import {
  ModelContractError,
  parseStructured,
  type ChatModel,
  type ChatRequest,
  type ChatResult,
  type VisionModel,
  type VisionRequest,
  type VisionResult,
} from "./types";

/**
 * 脚本化（确定性）模型：用于测试、离线回放（LLM replay）。
 *
 * handler 返回：
 * - string：当作原始文本；提供 schema 时走 JSON 解析 + 校验。
 * - object：当作已结构化结果；提供 schema 时校验，未提供则直接作为 parsed。
 */

function toResult(produced: string | unknown, schema: Schema<unknown> | undefined): { text: string; parsed: unknown } {
  if (typeof produced === "string") {
    return {
      text: produced,
      parsed: schema ? parseStructured(produced, schema) : undefined,
    };
  }
  if (schema) {
    try {
      schema.parse(produced);
    } catch (err) {
      throw new ModelContractError(`脚本化输出不满足 schema：${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { text: JSON.stringify(produced), parsed: produced };
}

export type ScriptedHandler = (request: ChatRequest) => string | unknown;

export class ScriptedChatModel implements ChatModel {
  readonly id = "model.chat.scripted";
  readonly promptVersion = "1";

  constructor(
    readonly model: string,
    private readonly handler: ScriptedHandler
  ) {}

  async generate(request: ChatRequest): Promise<ChatResult> {
    const { text, parsed } = toResult(this.handler(request), request.schema);
    return { text, parsed, model: this.model };
  }
}

export type ScriptedVisionHandler = (request: VisionRequest) => string | unknown;

export class ScriptedVisionModel implements VisionModel {
  readonly id = "model.vision.scripted";
  readonly promptVersion = "1";

  constructor(
    readonly model: string,
    private readonly handler: ScriptedVisionHandler
  ) {}

  async read(request: VisionRequest): Promise<VisionResult> {
    const { text, parsed } = toResult(this.handler(request), request.schema);
    return { text, parsed, model: this.model };
  }
}
