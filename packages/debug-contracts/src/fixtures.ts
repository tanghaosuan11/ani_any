export interface FixtureVerifyStage {
  stageId: string;
  kind: "added" | "removed" | "changed";
  before?: string;
  after?: string;
}

export interface FixtureVerifyResult {
  runId: string;
  question: string;
  ok: boolean;
  failedStageId?: string;
  error?: string;
  /** 现算产物与冻结时的 hash 不一致的阶段。 */
  changed: FixtureVerifyStage[];
}

export interface FixtureVerifySummary {
  results: FixtureVerifyResult[];
  total: number;
  changed: number;
  failed: number;
}
