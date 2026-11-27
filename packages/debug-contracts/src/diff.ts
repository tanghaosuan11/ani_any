export interface DiffStage {
  stageId: string;
  before?: string;
  after?: string;
  beforeStatus?: string;
  afterStatus?: string;
}

export interface DiffResult {
  a: string;
  b: string;
  stages: DiffStage[];
}

export interface TraceStep {
  stage: string;
  text: string;
  /** 相对该阶段产物 payload 的 JSON 路径（如 `scenes[0].beats[2]`）。 */
  path?: string;
}

export interface TraceResult {
  nodeId: string;
  found: boolean;
  steps: TraceStep[];
  error?: string;
}

export type VisualDiffResult =
  | {
      ok: true;
      width: number;
      height: number;
      changed: number;
      total: number;
      ratio: number;
      before: string;
      after: string;
      diff: string;
    }
  | { ok: false; error: string };

export interface ArtifactDiffChange {
  path: string;
  kind: "added" | "removed" | "changed";
  before?: string;
  after?: string;
}

export interface ArtifactDiffResult {
  a: string;
  b: string;
  changes: ArtifactDiffChange[];
}
