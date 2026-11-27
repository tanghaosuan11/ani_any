import type { ArtifactEnvelope, ArtifactRef, Diagnostic, StageFailure } from "@aniany/contracts";
import type { Recordings, Timing } from "./timing";

export type RunMode = "live" | "disk";

export interface GraphInput {
  runId: string;
  status: string;
  stageRuns: StageRunView[];
}

export type GraphStageRun = StageRunView;

export interface ArtifactNode {
  ref: ArtifactRef;
  stageId: string;
  producer: ArtifactEnvelope<unknown>["producer"];
  inputRefs: ArtifactRef[];
  producedBy: { runId: string; stageRunId: string; at: string; completedAt?: string; ms?: number };
  consumedBy: Array<{ runId: string; stageId: string }>;
  diagnostics?: Diagnostic[];
}

export interface ArtifactGraph {
  runId: string;
  status: string;
  /** key = contentHash。 */
  nodes: ReadonlyMap<string, ArtifactNode>;
  byStage: ReadonlyMap<string, ArtifactNode>;
  stageRuns: GraphStageRun[];
  failures: Array<{ stageId: string; failure: StageFailure }>;
}

/** Map 不能直接 JSON 序列化，HTTP 传输用 Record 形态。 */
export interface ArtifactGraphView {
  runId: string;
  status: string;
  nodes: Record<string, ArtifactNode>;
  byStage: Record<string, ArtifactNode>;
  stageRuns: GraphStageRun[];
  failures: Array<{ stageId: string; failure: StageFailure }>;
}

export interface StageRunView {
  stageId: string;
  stageRunId: string;
  status: string;
  contractVersion: string;
  implementationVersion?: string;
  inputRefs: ArtifactRef[];
  outputRef?: ArtifactRef;
  cacheKey?: string;
  skippedSourceStageRunId?: string;
  skipReason?: string;
  attempts: number;
  repairs: number;
  failure?: StageFailure;
  startedAt: string;
  completedAt?: string;
}

export interface ManifestView {
  runId: string;
  workflowId: string;
  workflowVersion: string;
  status: string;
  seedHash: string;
  stageRuns: StageRunView[];
  createdAt: string;
  updatedAt: string;
  outputs: Record<string, ArtifactRef>;
}

export interface RunSummary {
  runId: string;
  question: string;
  status: string;
  source: string;
  createdAt: string;
  label?: string;
  domain?: string;
  model?: string;
  compiledOk?: boolean;
  durationMs?: number;
  totalMs?: number;
}

export interface RunMetaView {
  runId: string;
  question: string;
  source?: string;
  /** 重跑 / 重调的来源运行。 */
  parentRunId?: string;
  status?: string;
  createdAt?: string;
  domain?: string;
  label?: string;
  model?: string;
  compiledOk?: boolean;
  durationMs?: number;
  routing?: unknown;
  error?: string;
  enhancement?: unknown;
  timing?: Timing;
  stages?: unknown;
  coverage?: unknown;
}

export interface StageInputView {
  stageId: string;
  ref: ArtifactRef;
  envelope?: ArtifactEnvelope<unknown>;
  error?: string;
}

export interface StageDetail {
  stageId: string;
  stageRun: StageRunView;
  ref?: ArtifactRef;
  envelope?: ArtifactEnvelope<unknown>;
  inputs: StageInputView[];
  /** 磁盘 manifest 里该阶段的产物 hash（现算模式用来判断产物是否被当前代码改变）。 */
  diskContentHash?: string;
  error?: string;
}

export interface RunDetail {
  runId: string;
  mode: RunMode;
  error?: string;
  meta?: RunMetaView;
  manifest: ManifestView;
  timing?: Timing;
  recordings?: Recordings;
}
