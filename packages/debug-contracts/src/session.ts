import type { ArtifactRef } from "@aniany/contracts";

export interface SessionFocus {
  stageId: string;
  node?: string;
  panel?: string;
  time?: number;
  jsonPath?: string;
}

/** 钉住的产物：跨阶段/跨运行对比用。 */
export interface ArtifactPin {
  sourceId: string;
  runId: string;
  stageId: string;
  ref: ArtifactRef;
  pinnedAt: string;
}

export interface SessionFilters {
  search: string;
  onlyFailed: boolean;
  onlyStarred: boolean;
  nodeQuery: string;
  nodeOnlyId: boolean;
  nodeOnlyVisible: boolean;
  nodeShowTransforms: boolean;
  collapsed: string[];
}

export interface DebugSession {
  id: string;
  sourceId: string;
  runId: string;
  focus: SessionFocus;
  pins: ArtifactPin[];
  compareRunId?: string;
  filters: SessionFilters;
  history: Array<{ at: string; label: string; focus: SessionFocus }>;
}

export interface SessionStore {
  tabs: DebugSession[];
  activeTabId: string;
  open(sourceId: string, runId: string, focus?: Partial<SessionFocus>): void;
  close(tabId: string): void;
  activate(tabId: string): void;
  update(tabId: string, patch: Partial<DebugSession>): void;
  focus(tabId: string, patch: Partial<SessionFocus>): void;
  pin(tabId: string, pin: ArtifactPin): void;
  back(tabId: string): void;
}
