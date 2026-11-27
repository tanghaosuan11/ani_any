export type {
  DiffResult,
  DiffStage,
  EditHistoryEntry,
  EditOutcome,
  ManifestView,
  RecordedChatCall,
  RecordedVisionCall,
  Recordings,
  RunDetail,
  RunMetaView,
  RunMode,
  RunSummary,
  SessionFocus,
  StageDetail,
  StageImpact,
  StageInputView,
  StageRunView,
  Timing,
  TimingCall,
  TimingStage,
  TraceResult,
  TraceStep,
  VisualDiffResult,
} from "@aniany/debug-contracts";

import type { EditOutcome } from "@aniany/debug-contracts";

/** 旧组件沿用的名字；与 EditOutcome 同构。 */
export type EditPayloadResponse = EditOutcome;
