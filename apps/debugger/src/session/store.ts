import type { DebugSession, ArtifactPin, SessionFocus } from "@aniany/debug-contracts";

export interface SessionSnapshot {
  tabs: DebugSession[];
  activeTabId: string;
}

type Listener = () => void;

const DEFAULT_FILTERS: DebugSession["filters"] = {
  search: "",
  onlyFailed: false,
  onlyStarred: false,
  nodeQuery: "",
  nodeOnlyId: false,
  nodeOnlyVisible: false,
  nodeShowTransforms: false,
  collapsed: [],
};

let tabSeq = 0;

function createSession(
  sourceId: string,
  runId: string,
  focus?: Partial<SessionFocus>,
  filters?: DebugSession["filters"],
  pins?: DebugSession["pins"]
): DebugSession {
  tabSeq += 1;
  return {
    id: `tab-${tabSeq}`,
    sourceId,
    runId,
    focus: { stageId: "", ...focus },
    pins: pins ? [...pins] : [],
    filters: { ...(filters ?? DEFAULT_FILTERS) },
    history: [],
  };
}

/**
 * 会话状态：run/stage/选中/过滤/锚点。
 *
 * 第一版 UI 是单标签策略（open 会替换当前标签），但 store 本身按 tabs 组织，
 * 多标签只需要在 Shell 放开渲染，不需要改这个契约。
 * 播放头时间不进来：它每帧变化，走 App 的 ref + 写 URL 节流。
 */
export class SessionStore {
  private state: SessionSnapshot = { tabs: [], activeTabId: "" };
  private readonly listeners = new Set<Listener>();

  getSnapshot = (): SessionSnapshot => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  active(): DebugSession | undefined {
    return this.state.tabs.find((tab) => tab.id === this.state.activeTabId);
  }

  /** 打开 run：同一个 run 复用当前标签（保留 focus），否则替换成新标签。 */
  open(sourceId: string, runId: string, focus?: Partial<SessionFocus>): DebugSession {
    const current = this.active();
    if (current && current.sourceId === sourceId && current.runId === runId) {
      if (focus) this.focus(current.id, focus);
      return current;
    }
    const tab = createSession(sourceId, runId, focus, current?.filters, current?.pins);
    this.emit({ tabs: [tab], activeTabId: tab.id });
    return tab;
  }

  /** 追加一个新标签（不替换），用于并排调试多条运行。 */
  addTab(sourceId: string, runId: string, focus?: Partial<SessionFocus>): DebugSession {
    const current = this.active();
    const tab = createSession(sourceId, runId, focus, current?.filters, current?.pins);
    this.emit({ tabs: [...this.state.tabs, tab], activeTabId: tab.id });
    return tab;
  }

  close(tabId: string): void {
    const tabs = this.state.tabs.filter((tab) => tab.id !== tabId);
    const activeTabId = this.state.activeTabId === tabId ? (tabs[tabs.length - 1]?.id ?? "") : this.state.activeTabId;
    this.emit({ tabs, activeTabId });
  }

  activate(tabId: string): void {
    if (!this.state.tabs.some((tab) => tab.id === tabId)) return;
    this.emit({ ...this.state, activeTabId: tabId });
  }

  update(tabId: string, patch: Partial<DebugSession>): void {
    this.emit({
      ...this.state,
      tabs: this.state.tabs.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab)),
    });
  }

  focus(tabId: string, patch: Partial<SessionFocus>): void {
    const tab = this.state.tabs.find((candidate) => candidate.id === tabId);
    if (!tab) return;
    const focus: SessionFocus = { ...tab.focus, ...patch };
    const stageChanged = patch.stageId !== undefined && patch.stageId !== tab.focus.stageId;
    const history = stageChanged
      ? [...tab.history, { at: new Date().toISOString(), label: focus.stageId, focus: tab.focus }].slice(-30)
      : tab.history;
    this.emit({
      ...this.state,
      tabs: this.state.tabs.map((candidate) => (candidate.id === tabId ? { ...candidate, focus, history } : candidate)),
    });
  }

  setFilters(tabId: string, patch: Partial<DebugSession["filters"]>): void {
    const tab = this.state.tabs.find((candidate) => candidate.id === tabId);
    if (!tab) return;
    this.update(tabId, { filters: { ...tab.filters, ...patch } });
  }

  /** 钉住/取消钉住一个产物（按 run + contentHash 去重）。 */
  pin(tabId: string, pin: ArtifactPin): void {
    const tab = this.state.tabs.find((candidate) => candidate.id === tabId);
    if (!tab) return;
    const exists = tab.pins.some((candidate) => candidate.runId === pin.runId && candidate.ref.contentHash === pin.ref.contentHash);
    const pins = exists
      ? tab.pins.filter((candidate) => !(candidate.runId === pin.runId && candidate.ref.contentHash === pin.ref.contentHash))
      : [...tab.pins, pin];
    this.update(tabId, { pins });
  }

  back(tabId: string): void {
    const tab = this.state.tabs.find((candidate) => candidate.id === tabId);
    const previous = tab?.history[tab.history.length - 1];
    if (!tab || !previous) return;
    this.emit({
      ...this.state,
      tabs: this.state.tabs.map((candidate) =>
        candidate.id === tabId ? { ...candidate, focus: previous.focus, history: tab.history.slice(0, -1) } : candidate
      ),
    });
  }

  private emit(next: SessionSnapshot): void {
    this.state = next;
    for (const listener of this.listeners) listener();
  }
}

export const sessionStore = new SessionStore();
