import { readFileSync, writeFileSync } from "node:fs";
import type { ChatModel, ChatRequest, ChatResult, VisionModel, VisionRequest, VisionResult } from "./types";

/**
 * 模型录制 / 回放（LLM replay：录制响应离线跑）。
 *
 * Recording* 把真实模型响应记录下来，Replay* 离线按序回放。
 * 用于：真实模型跑一次录制，测试/回归/调试可离线复现。
 */

export interface RecordedChatCall {
  request: ChatRequest;
  result: ChatResult;
}

export interface RecordedVisionCall {
  request: VisionRequest;
  result: VisionResult;
}

export class RecordingChatModel implements ChatModel {
  readonly id = "model.chat.recording";
  readonly calls: RecordedChatCall[] = [];

  constructor(private readonly inner: ChatModel) {}

  get model(): string {
    return this.inner.model;
  }
  get promptVersion(): string {
    return this.inner.promptVersion;
  }

  async generate(request: ChatRequest): Promise<ChatResult> {
    const result = await this.inner.generate(request);
    this.calls.push({ request, result });
    return result;
  }
}

export class RecordingVisionModel implements VisionModel {
  readonly id = "model.vision.recording";
  readonly calls: RecordedVisionCall[] = [];

  constructor(private readonly inner: VisionModel) {}

  get model(): string {
    return this.inner.model;
  }
  get promptVersion(): string {
    return this.inner.promptVersion;
  }

  async read(request: VisionRequest): Promise<VisionResult> {
    const result = await this.inner.read(request);
    this.calls.push({ request, result });
    return result;
  }
}

export class ReplayChatModel implements ChatModel {
  readonly id = "model.chat.replay";
  readonly model: string;
  readonly promptVersion: string;
  private index = 0;

  constructor(
    private readonly recorded: RecordedChatCall[],
    opts?: { model?: string; promptVersion?: string }
  ) {
    this.model = opts?.model ?? "replay";
    this.promptVersion = opts?.promptVersion ?? "1";
  }

  async generate(_request: ChatRequest): Promise<ChatResult> {
    const call = this.recorded[this.index++];
    if (!call) throw new Error("REPLAY_EXHAUSTED：回放调用次数超出录制");
    return call.result;
  }
}

export class ReplayVisionModel implements VisionModel {
  readonly id = "model.vision.replay";
  readonly model: string;
  readonly promptVersion: string;
  private index = 0;

  constructor(
    private readonly recorded: RecordedVisionCall[],
    opts?: { model?: string; promptVersion?: string }
  ) {
    this.model = opts?.model ?? "replay-vision";
    this.promptVersion = opts?.promptVersion ?? "1";
  }

  async read(_request: VisionRequest): Promise<VisionResult> {
    const call = this.recorded[this.index++];
    if (!call) throw new Error("REPLAY_EXHAUSTED：回放调用次数超出录制");
    return call.result;
  }
}

export interface RecordingFile {
  chat?: RecordedChatCall[];
  vision?: RecordedVisionCall[];
}

export function saveRecordings(path: string, data: RecordingFile): void {
  writeFileSync(path, JSON.stringify(data, null, 2), "utf-8");
}

export function loadRecordings(path: string): RecordingFile {
  return JSON.parse(readFileSync(path, "utf-8")) as RecordingFile;
}
