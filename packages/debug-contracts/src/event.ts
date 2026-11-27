import type { StageFailure } from "@aniany/contracts";

export type DebugEvent =
  | { type: "build"; seq: number }
  | { type: "build-error"; message: string }
  | { type: "artifact"; runId: string; stageId: string; contentHash: string }
  | { type: "stage-failed"; runId: string; stageId: string; failure: StageFailure }
  | { type: "progress"; taskId: string; label: string; done: number; total?: number }
  | { type: "task-done"; taskId: string; ok: boolean; error?: string };
