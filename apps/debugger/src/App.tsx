import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { ArtifactDiffResult, ArtifactPin, DebugSession, FixtureVerifySummary } from "@aniany/debug-contracts";
import { diffStageSnapshots, stageSnapshots } from "@aniany/debug-core";
import { data } from "./data/client";
import type { SourceKind } from "./data/client";
import type { RunDetail, RunSummary, StageDetail } from "./types";
import { sessionStore } from "./session/store";
import { readLocationSession, sessionHash } from "./session/url";
import { TabBar } from "./workbench/tab-bar";
import { cn, errorOf } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DiffView } from "./components/diff-view";
import { AllModelCalls } from "./components/model-calls";
import { DiagnosePanel } from "./components/diagnose-panel";
import { EditsPanel } from "./components/edits-panel";
import { ArtifactComparePanel } from "./components/artifact-compare-panel";
import { EmbedView } from "./components/embed-view";
import { CompareView } from "./components/compare-view";
import { GraphPanel } from "./components/graph-panel";
import { RegressionPanel } from "./components/regression-panel";
import { PinBar } from "./components/pin-bar";
import { ArtifactDiffPanel } from "./components/artifact-diff-panel";
import { SearchDialog } from "./components/search-dialog";
import { MetaPanel, RailTitle, RunList, StageRail } from "./components/sidebar";
import { readNotes, setNote, setStar, writeNotes, type NoteMap } from "@/lib/run-notes";
import { StageView, type StageInitial } from "./components/stage-view";

type BannerKind = "" | "loading" | "error";

const EMBED = new URLSearchParams(location.search).get("embed") === "1";
const SYNC_CHANNEL = "aniany.debugger.sync";

const PERSIST = {
  search: "aniany.debugger.search",
  onlyStarred: "aniany.debugger.onlyStarred",
  onlyFailed: "aniany.debugger.onlyFailed",
} as const;

const PINS_KEY = "aniany.debugger.pins.v1";

function isArtifactPin(value: unknown): value is ArtifactPin {
  if (!value || typeof value !== "object") return false;
  const pin = value as Partial<ArtifactPin>;
  const ref = pin.ref as { contentHash?: unknown } | undefined;
  return (
    typeof pin.runId === "string" &&
    typeof pin.stageId === "string" &&
    typeof ref === "object" &&
    ref !== null &&
    typeof ref.contentHash === "string"
  );
}

function readPins(): ArtifactPin[] {
  try {
    const raw = localStorage.getItem(PINS_KEY);
    if (!raw) return [];
    const value = JSON.parse(raw) as unknown;
    return Array.isArray(value) ? value.filter(isArtifactPin).slice(-20) : [];
  } catch {
    return [];
  }
}

function writePins(pins: readonly ArtifactPin[]): void {
  try {
    localStorage.setItem(PINS_KEY, JSON.stringify(pins.slice(-20)));
  } catch {
    // 存储不可用时只保留内存。
  }
}

function readPersistedFilters(): Partial<DebugSession["filters"]> {
  const read = <T,>(key: string, fallback: T): T => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  };
  return {
    search: read(PERSIST.search, ""),
    onlyStarred: read(PERSIST.onlyStarred, false),
    onlyFailed: read(PERSIST.onlyFailed, false),
  };
}

function writePersistedFilters(filters: DebugSession["filters"]): void {
  try {
    sessionStorage.setItem(PERSIST.search, JSON.stringify(filters.search));
    sessionStorage.setItem(PERSIST.onlyStarred, JSON.stringify(filters.onlyStarred));
    sessionStorage.setItem(PERSIST.onlyFailed, JSON.stringify(filters.onlyFailed));
  } catch {
    // 存储不可用时只更新内存。
  }
}

function rerunOptions(detail: RunDetail | null): string[] {
  if (!detail) return [];
  const preferred = ["content-model", "direction", "composition", "compile", "coverage", "verification"];
  const available = new Set(detail.manifest.stageRuns.map((run) => run.stageId));
  const options = preferred.filter((stageId) => available.has(stageId));
  return options.length > 0 ? options : detail.manifest.stageRuns.map((run) => run.stageId);
}

export function App() {
  if (EMBED) return <EmbedView />;
  return <Debugger />;
}

function Debugger() {
  const snapshot = useSyncExternalStore(sessionStore.subscribe, sessionStore.getSnapshot);
  const session = snapshot.tabs.find((tab) => tab.id === snapshot.activeTabId);
  const active = session?.focus.stageId ?? "";

  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [stage, setStage] = useState<StageDetail | null>(null);
  const [initial, setInitial] = useState<StageInitial>({});
  const [banner, setBanner] = useState<{ text: string; kind: BannerKind }>({ text: "", kind: "" });
  const [question, setQuestion] = useState("");
  const [rerunFrom, setRerunFrom] = useState("");
  const [freezeOpen, setFreezeOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [regressionOpen, setRegressionOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareTarget, setCompareTarget] = useState<string | undefined>(undefined);
  const [artifactDiff, setArtifactDiff] = useState<{ pin: ArtifactPin; result: ArtifactDiffResult } | null>(null);
  const [notes, setNotes] = useState<NoteMap>(() => readNotes());

  const runToken = useRef(0);
  const stageToken = useRef(0);
  /** 溯源/搜索跳转：下一次 openStage 把它塞进 initial，交给输出 JSON 展开定位。 */
  const jumpPathRef = useRef<string | undefined>(undefined);
  /** 最近一次播放头：不放进 store（每帧变化），写 hash 时合并。 */
  const lastTimeRef = useRef<number | undefined>(undefined);
  const detailRef = useRef<RunDetail | null>(null);
  detailRef.current = detail;

  const showBanner = useCallback((text: string, kind: BannerKind = "") => setBanner({ text, kind }), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 前端构建失败：页面不刷新，但要让用户知道改的代码没生效。
  useEffect(() => {
    const onBuildError = (event: Event): void => {
      const message = (event as CustomEvent<string>).detail;
      showBanner(`前端构建失败：${message}`, "error");
    };
    window.addEventListener("aniany:build-error", onBuildError);
    return () => window.removeEventListener("aniany:build-error", onBuildError);
  }, [showBanner]);

  const syncChannel = useRef<BroadcastChannel | null>(null);  useEffect(() => {
    try {
      syncChannel.current = new BroadcastChannel(SYNC_CHANNEL);
    } catch {
      syncChannel.current = null;
    }
    return () => syncChannel.current?.close();
  }, []);

  const writeHash = useCallback((): void => {
    const tab = sessionStore.active();
    if (!tab) return;
    const next = sessionHash(tab, lastTimeRef.current);
    if (location.hash !== next) history.replaceState(null, "", next);
  }, []);

  const lastTimeWrite = useRef(0);
  const onTime = useCallback(
    (ms: number): void => {
      lastTimeRef.current = ms;
      syncChannel.current?.postMessage({ type: "time", time: ms });
      const now = performance.now();
      if (now - lastTimeWrite.current < 600) return;
      lastTimeWrite.current = now;
      writeHash();
    },
    [writeHash]
  );

  const setFilters = useCallback(
    (patch: Partial<DebugSession["filters"]>): void => {
      const tab = sessionStore.active();
      if (!tab) return;
      sessionStore.setFilters(tab.id, patch);
      writePersistedFilters({ ...tab.filters, ...patch });
    },
    []
  );

  const openStage = useCallback(
    async (stageId: string, current: RunDetail): Promise<void> => {
      const token = ++stageToken.current;
      const tab = sessionStore.active();
      const restore = tab?.focus;
      const sameStage = restore?.stageId === stageId;
      let panel = sameStage ? restore?.panel : undefined;
      if (panel === "__none") panel = undefined;
      const node = sameStage ? restore?.node : undefined;
      const time = sameStage ? restore?.time : undefined;
      const focusPath = jumpPathRef.current;
      jumpPathRef.current = undefined;

      if (tab) {
        sessionStore.focus(tab.id, { stageId, node, panel, time, jsonPath: focusPath });
      }
      setInitial({
        ...(node ? { node } : {}),
        ...(panel ? { panel } : {}),
        ...(time ? { time } : {}),
        ...(focusPath ? { focusPath } : {}),
      });
      setStage(null);
      writeHash();

      if (
        stageId === "__models" ||
        stageId === "__diff" ||
        stageId === "__graph" ||
        stageId === "__diagnose" ||
        stageId === "__edits" ||
        stageId === "__artifacts"
      ) {
        return;
      }

      showBanner("加载阶段…", "loading");
      try {
        const source: SourceKind = sessionStore.active()?.sourceId === "fixture" ? "fixture" : "run";
        const next = await data.openStage(current.runId, stageId, false, source);
        if (token !== stageToken.current) return;
        setStage(next);
        showBanner(current.error ? `现算失败，已回退磁盘产物：${current.error}` : "", current.error ? "error" : "");
      } catch (error) {
        if (token !== stageToken.current) return;
        showBanner(`加载阶段失败：${errorOf(error)}`, "error");
      }
    },
    [showBanner, writeHash]
  );

  const loadRun = useCallback(
    async (tabId: string, runId: string, refresh = false, wantedStage?: string): Promise<RunDetail | null> => {
      const token = ++runToken.current;
      const tab = sessionStore.getSnapshot().tabs.find((candidate) => candidate.id === tabId);
      const source: SourceKind = tab?.sourceId === "fixture" ? "fixture" : "run";
      showBanner("加载运行…", "loading");
      try {
        const next = await data.openRun(runId, refresh, source);
        if (token !== runToken.current) return null;
        setDetail(next);
        const stageIds = next.manifest.stageRuns.map((run) => run.stageId);
        const wanted = wantedStage ?? tab?.focus.stageId ?? "";
        const nextActive =
          wanted === "__models" ||
          wanted === "__diff" ||
          wanted === "__graph" ||
          wanted === "__diagnose" ||
          wanted === "__edits" ||
          wanted === "__artifacts" ||
          stageIds.includes(wanted)
            ? wanted
            : (stageIds[0] ?? "__models");
        await openStage(nextActive, next);
        if (token !== runToken.current) return null;
        showBanner(next.error ? `现算失败，已回退磁盘产物：${next.error}` : "", next.error ? "error" : "");
        return next;
      } catch (error) {
        if (token !== runToken.current) return null;
        showBanner(`打开运行失败：${errorOf(error)}`, "error");
        return null;
      }
    },
    [openStage, showBanner]
  );

  const openRun = useCallback(
    async (runId: string, refresh = false, wantedStage?: string): Promise<RunDetail | null> => {
      const source = sessionStore.active()?.sourceId ?? "run";
      const tab = sessionStore.open(source, runId, wantedStage ? { stageId: wantedStage } : undefined);
      return loadRun(tab.id, runId, refresh, wantedStage);
    },
    [loadRun]
  );

  const openInNewTab = useCallback(
    async (runId: string): Promise<void> => {
      const source = sessionStore.active()?.sourceId ?? "run";
      const tab = sessionStore.addTab(source, runId);
      await loadRun(tab.id, runId, false);
    },
    [loadRun]
  );

  // 切标签：活动标签的 run 变了就重新加载（数据只保留活动标签）。
  useEffect(() => {
    if (!session?.runId) return;
    if (detailRef.current?.runId === session.runId) return;
    void loadRun(session.id, session.runId, false, session.focus.stageId || undefined);
  }, [session?.id, session?.runId, loadRun]);

  // URL 外部变化（浏览器前进/后退、手改 hash）：反向驱动会话。
  useEffect(() => {
    const onHashChange = (): void => {
      const next = readLocationSession(window.location.hash);
      if (!next.runId) return;
      const tab = sessionStore.active();
      if (!tab || tab.runId !== next.runId) {
        void openRun(next.runId, false, next.focus.stageId);
        return;
      }
      if (next.focus.stageId && next.focus.stageId !== tab.focus.stageId) {
        const current = detailRef.current;
        if (current) void openStage(next.focus.stageId, current);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [openRun, openStage]);

  const loadRuns = useCallback(async (): Promise<void> => {
    const source = sessionStore.active()?.sourceId === "fixture" ? "fixture" : "run";
    setRuns(await data.listRuns(source));
  }, []);

  // 运行列表自动刷新：别的进程跑完的 run 不用手点「刷新」（页面隐藏时跳过）。
  useEffect(() => {
    const source: SourceKind = session?.sourceId === "fixture" ? "fixture" : "run";
    let active = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = (): void => {
      if (document.visibilityState !== "visible") return;
      void data
        .listRuns(source)
        .then((list) => {
          if (active) setRuns(list);
        })
        .catch(() => undefined);
    };
    timer = setInterval(tick, 8000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      active = false;
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [session?.sourceId]);

  const switchSource = useCallback(
    async (next: SourceKind): Promise<void> => {
      try {
        const list = await data.listRuns(next);
        setRuns(list);
        if (list.length === 0) {
          showBanner(next === "fixture" ? "没有冻结的 fixture（先冻结一条运行）" : "没有运行");
          return;
        }
        const tab = sessionStore.open(next, list[0]!.runId);
        await loadRun(tab.id, list[0]!.runId, false);
      } catch (error) {
        showBanner(`切换来源失败：${errorOf(error)}`, "error");
      }
    },
    [loadRun, showBanner]
  );

  useEffect(() => {
    void (async () => {
      let list: RunSummary[];
      try {
        list = await data.listRuns("run");
        setRuns(list);
      } catch (error) {
        showBanner(`读取运行列表失败：${errorOf(error)}`, "error");
        return;
      }
      const restored = readLocationSession(window.location.hash);
      const runId = restored.runId && list.some((run) => run.runId === restored.runId) ? restored.runId : list[0]?.runId;
      if (!runId) {
        showBanner("ai-runs 下还没有可调试的运行。先跑一次 pnpm generate，或点“离线试跑”。");
        return;
      }
      const persistedPins = readPins();
      const tab = sessionStore.open("run", runId, restored.focus);
      sessionStore.setFilters(tab.id, readPersistedFilters());
      if (persistedPins.length > 0) sessionStore.update(tab.id, { pins: persistedPins });
      await loadRun(tab.id, runId, false, restored.focus.stageId);
    })();
  }, [loadRun, showBanner]);

  useEffect(() => {
    const options = rerunOptions(detail);
    setRerunFrom((prev) => (options.includes(prev) ? prev : options.includes("direction") ? "direction" : (options[0] ?? "")));
  }, [detail]);

  const rerunFromStage = async (from?: string): Promise<void> => {
    const current = detailRef.current;
    if (!current) return;
    const start = from || rerunFrom;
    showBanner(`重算中…（从 ${start || "默认阶段"}）`, "loading");
    try {
      const result = await data.rerun(current.runId, start || undefined);
      await loadRuns();
      await openRun(result.runId, true);
    } catch (error) {
      showBanner(`重算失败：${errorOf(error)}`, "error");
    }
  };

  const rerun = async (): Promise<void> => rerunFromStage();

  const recallStageModel = async (stageId: string): Promise<void> => {
    const current = detailRef.current;
    if (!current) return;
    if (!window.confirm(`重调 ${stageId} 会真实调用模型并消耗 token，结果写进一条新运行。继续？`)) return;
    showBanner(`重调 ${stageId} 的模型…`, "loading");
    try {
      const result = await data.recall(current.runId, stageId);
      await loadRuns();
      await openRun(result.runId, true);
    } catch (error) {
      showBanner(`重调失败：${errorOf(error)}`, "error");
    }
  };

  const freeze = async (): Promise<void> => {
    const current = detailRef.current;
    if (!current) return;
    showBanner("冻结中…", "loading");
    try {
      const result = await data.freeze(current.runId);
      showBanner(`已冻结 → ${result.target}（模型阶段：${result.copied.join(", ") || "无"}）`);
    } catch (error) {
      showBanner(`冻结失败：${errorOf(error)}`, "error");
    }
  };

  const offline = async (): Promise<void> => {
    showBanner("离线试跑中…", "loading");
    try {
      const result = await data.offline(question.trim() || "解方程 2x + 3 = 7");
      await loadRuns();
      await openRun(result.runId, true);
    } catch (error) {
      showBanner(`离线试跑失败：${errorOf(error)}`, "error");
    }
  };

  const onSelect = useCallback(
    (id: string | undefined): void => {
      const tab = sessionStore.active();
      if (tab) sessionStore.focus(tab.id, { node: id });
      writeHash();
    },
    [writeHash]
  );

  const onPanel = useCallback(
    (panelId: string): void => {
      const tab = sessionStore.active();
      if (tab) sessionStore.focus(tab.id, { panel: panelId || undefined });
      writeHash();
    },
    [writeHash]
  );

  const onJump = useCallback(
    (stageId: string, path: string): void => {
      jumpPathRef.current = path;
      const current = detailRef.current;
      if (current) void openStage(stageId, current);
    },
    [openStage]
  );

  const onPayloadSaved = useCallback(
    (result: { contentHash: string; playableUpdated: boolean }): void => {
      const before = detailRef.current;
      const stageId = sessionStore.active()?.focus.stageId;
      if (!before) return;
      void (async () => {
        const after = await openRun(before.runId, true, stageId);
        if (!after) return;
        const diff = diffStageSnapshots(stageSnapshots(before.manifest.stageRuns), stageSnapshots(after.manifest.stageRuns));
        const downstream = [...diff.changed, ...diff.added].filter((id) => id !== stageId);
        const parts = [`产物已保存（${result.contentHash.slice(0, 12)}）`];
        parts.push(
          downstream.length > 0
            ? `下游变化 ${downstream.length} 个：${downstream.slice(0, 5).join(" / ")}${downstream.length > 5 ? " 等" : ""}`
            : "下游产物无变化"
        );
        if (diff.statusChanged.length > 0) {
          parts.push(`状态变化：${diff.statusChanged.map((item) => `${item.stageId} ${item.from}→${item.to}`).join("，")}`);
        }
        const compile = after.manifest.stageRuns.find((run) => run.stageId === "compile");
        if (!result.playableUpdated || compile?.status === "failed") {
          const failure = compile?.failure?.message;
          parts.push(failure ? `compile 失败：${failure}` : "下游现算失败");
          showBanner(parts.join(" · "), "error");
          return;
        }
        showBanner(parts.join(" · "));
      })();
    },
    [openRun, showBanner]
  );

  const openFixtureRun = useCallback(
    async (runId: string, stageId?: string): Promise<void> => {
      const tab = sessionStore.open("fixture", runId, stageId ? { stageId } : undefined);
      try {
        setRuns(await data.listRuns("fixture"));
      } catch {
        // 列表刷新失败不阻塞打开。
      }
      await loadRun(tab.id, runId, false, stageId);
    },
    [loadRun]
  );

  const pinCurrentStage = (): void => {
    const current = detailRef.current;
    const tab = sessionStore.active();
    if (!current || !stage?.ref || !tab) return;
    sessionStore.pin(tab.id, {
      sourceId: tab.sourceId,
      runId: current.runId,
      stageId: stage.stageId,
      ref: stage.ref,
      pinnedAt: new Date().toISOString(),
    });
  };

  const compareWithPin = useCallback(
    async (pin: ArtifactPin): Promise<void> => {
      const current = detailRef.current;
      if (!current) return;
      const currentStage = stage && stage.stageId === active ? stage : null;
      if (!currentStage?.ref) {
        showBanner("当前阶段没有可对比的产物（先打开一个具体阶段）", "error");
        return;
      }
      showBanner("对比产物…", "loading");
      try {
        const result = await data.artifactDiff({ aRunId: pin.runId, aRef: pin.ref, bRunId: current.runId, bRef: currentStage.ref });
        setArtifactDiff({ pin, result });
        showBanner("");
      } catch (error) {
        showBanner(`对比失败：${errorOf(error)}`, "error");
      }
    },
    [stage, active, showBanner]
  );

  const runCommand = useCallback(
    (id: string, args: Record<string, unknown>): void => {
      const current = detailRef.current;
      if (!current) return;
      setSearchOpen(false);
      void (async () => {
        try {
          const result = await data.runCommand(id, args);
          if (!result.ok) {
            showBanner(`命令失败：${result.error}`, "error");
            return;
          }
          if (id === "run.recompute" || id === "run.recall") {
            await loadRuns();
            const runId = (result.value as { runId?: string } | undefined)?.runId;
            if (runId) await openRun(runId, true);
            return;
          }
          if (id === "graph.read") {
            await openStage("__graph", current);
            return;
          }
          if (id === "stage.impact") {
            const impact = result.value as { recompute?: string[]; reuse?: string[]; editable?: boolean } | undefined;
            showBanner(
              impact?.editable === false
                ? "该阶段是确定性阶段，编辑不生效"
                : `影响：重算 ${impact?.recompute?.join(" / ") || "无"}；沿用 ${impact?.reuse?.join(" / ") || "无"}`
            );
            return;
          }
          if (id === "fixtures.verify") {
            const summary = result.value as FixtureVerifySummary | undefined;
            if (summary) {
              showBanner(`fixture 回归：${summary.total} 条，${summary.changed} 条有变化，${summary.failed} 条失败`);
            }
            return;
          }
          showBanner(`已执行 ${id}`);
        } catch (error) {
          showBanner(`命令失败：${errorOf(error)}`, "error");
        }
      })();
    },
    [loadRuns, openRun, openStage, showBanner]
  );

  const filters = session?.filters;
  const search = filters?.search ?? "";
  const onlyStarred = filters?.onlyStarred ?? false;
  const onlyFailed = filters?.onlyFailed ?? false;
  const source: SourceKind = session?.sourceId === "fixture" ? "fixture" : "run";

  useEffect(() => {
    if (!session) return;
    writePins(session.pins);
  }, [session?.pins]);

  let content: ReactNode = null;
  if (artifactDiff) {
    content = (
      <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">
        <ArtifactDiffPanel pin={artifactDiff.pin} result={artifactDiff.result} onClose={() => setArtifactDiff(null)} />
      </div>
    );
  } else if (compareOpen && detail) {
    content = (
      <div className="h-full min-h-0">
        <CompareView
          current={detail}
          runs={runs}
          {...(compareTarget ? { initialOther: compareTarget } : {})}
          onClose={() => {
            setCompareOpen(false);
            setCompareTarget(undefined);
          }}
          onError={(message) => showBanner(message, "error")}
        />
      </div>
    );
  } else if (regressionOpen) {
    content = (
      <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">
        <RegressionPanel
          onClose={() => setRegressionOpen(false)}
          onOpen={(runId, stageId) => {
            setRegressionOpen(false);
            void openFixtureRun(runId, stageId);
          }}
        />
      </div>
    );
  } else if (detail && active === "__models") {
    content = (
      <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">
        <AllModelCalls current={detail} onOpenStage={(stageId) => void openStage(stageId, detail)} />
      </div>
    );
  } else if (detail && active === "__diagnose") {
    content = (
      <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">
        <DiagnosePanel current={detail} source={source} onOpenStage={(stageId) => void openStage(stageId, detail)} />
      </div>
    );
  } else if (detail && active === "__edits") {
    content = (
      <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">
        <EditsPanel runId={detail.runId} source={source} onOpenStage={(stageId) => void openStage(stageId, detail)} />
      </div>
    );
  } else if (detail && active === "__artifacts") {
    content = (
      <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">
        <ArtifactComparePanel current={detail} runs={runs} source={source} initialStageId="compile" />
      </div>
    );
  } else if (detail && active === "__diff") {
    content = (
      <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">
        <DiffView current={detail} runs={runs} time={lastTimeRef.current} />
      </div>
    );
  } else if (detail && active === "__graph") {
    content = (
      <div className="h-full min-h-0 overflow-auto rounded-xl border border-border bg-card p-3 shadow-sm">
        <GraphPanel
          runId={detail.runId}
          source={source}
          onOpen={(stageId) => void openStage(stageId, detail)}
          onError={(message) => showBanner(message, "error")}
        />
      </div>
    );
  } else if (detail && stage) {
    content = (
      <StageView
        key={`${detail.runId}:${active}`}
        current={detail}
        stage={stage}
        initial={initial}
        readonly={source === "fixture"}
        source={source}
        pinned={Boolean(session?.pins.some((pin) => pin.runId === detail.runId && pin.stageId === active))}
        onPin={source === "run" && stage.ref ? pinCurrentStage : undefined}
        onSelect={onSelect}
        onPanel={onPanel}
        onTime={onTime}
        onRerunFrom={(stageId) => void rerunFromStage(stageId)}
        onRecall={(stageId) => void recallStageModel(stageId)}
        onError={(message) => showBanner(message, "error")}
        onSaved={onPayloadSaved}
        onJump={onJump}
        onOpenStage={(stageId) => void openStage(stageId, detail)}
      />
    );
  }

  return (
    <div className="grid h-screen grid-rows-1 grid-cols-[248px_minmax(0,1fr)] overflow-hidden">
      <aside className="flex h-full min-h-0 flex-col overflow-hidden border-r border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
          <h1 className="text-[13px] font-semibold tracking-tight whitespace-nowrap">AniAny Debugger</h1>
          <div className="ml-auto flex items-center gap-0.5">
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10.5px] text-muted-foreground" onClick={() => setSearchOpen(true)} title="搜索这次运行的所有阶段产物（⌘K）">
              搜索
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[10.5px] text-muted-foreground"
              onClick={() => void switchSource(source === "fixture" ? "run" : "fixture")}
              title="切换数据来源（ai-runs / 冻结 fixture）"
            >
              {source === "fixture" ? "fixture" : "runs"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[10.5px] text-muted-foreground"
              onClick={() => setRegressionOpen(true)}
              title="批量现算冻结 fixture，对比阶段产物 hash"
            >
              回归
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[10.5px] text-muted-foreground"
              onClick={() => {
                setCompareTarget(undefined);
                setCompareOpen(true);
              }}
              title="两条运行的 compile 并排播放，右侧跟随左侧播放头"
            >
              并排
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[10.5px] text-muted-foreground"
              title="复制当前链接（含 run / stage / 节点 / 时间）"
              onClick={() => void navigator.clipboard.writeText(location.href)}
            >
              链接
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[10.5px] text-muted-foreground"
              title="在只读弹窗里打开当前画布（主窗口的播放头会同步过去）"
              onClick={() => window.open(`${location.origin}${location.pathname}?embed=1${location.hash}`, "aniany-stage", "width=1280,height=760")}
            >
              弹窗
            </Button>
          </div>
          {detail && (
            <Badge
              variant="outline"
              className={detail.mode === "live" ? "border-emerald-600/40 text-emerald-700" : "border-amber-600/40 text-amber-700"}
            >
              {detail.mode}
            </Badge>
          )}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden border-b p-2.5">
          <div className="flex items-center gap-2">
            <RailTitle>运行 {runs.length}</RailTitle>
            <button
              className={cn(
                "ml-auto rounded px-1.5 py-0.5 text-[10px] transition-colors",
                onlyFailed ? "bg-red-500/15 text-red-700" : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setFilters({ onlyFailed: !onlyFailed })}
              title="只看失败的运行"
            >
              失败
            </button>
            <button
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] transition-colors",
                onlyStarred ? "bg-amber-500/15 text-amber-700" : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setFilters({ onlyStarred: !onlyStarred })}
              title="只看收藏的运行"
            >
              ★ 收藏
            </button>
          </div>
          <Input
            type="search"
            placeholder="搜索问题 / 标签 / runId"
            autoComplete="off"
            value={search}
            onChange={(event) => setFilters({ search: event.target.value })}
            className="h-8"
          />
          <ScrollArea className="-mx-1 min-h-0 flex-1 overflow-hidden px-1">
            <RunList
              runs={runs}
              search={search}
              currentId={detail?.runId}
              notes={notes}
              onlyStarred={onlyStarred}
              onlyFailed={onlyFailed}
              onOpen={(runId, options) => {
                if (options?.newTab) void openInNewTab(runId);
                else void openRun(runId, false);
              }}
              onToggleStar={(runId) => {
                setNotes((current) => {
                  const next = setStar(current, runId, !current[runId]?.star);
                  writeNotes(next);
                  return next;
                });
              }}
            />
          </ScrollArea>
        </div>
        <div className="max-h-[32vh] shrink-0 overflow-auto border-b p-2.5">
          <RailTitle>阶段 {detail?.manifest.stageRuns.length ?? 0}</RailTitle>
          <StageRail detail={detail} active={active} onOpen={(stageId) => void openStage(stageId, detail!)} />
        </div>
        {detail ? (
          <div className="shrink-0 border-b p-2.5">
            <RailTitle>备注</RailTitle>
            <textarea
              key={detail.runId}
              defaultValue={notes[detail.runId]?.note ?? ""}
              placeholder="这个 run 是什么问题…（失焦保存）"
              onBlur={(event) => {
                const value = event.target.value;
                setNotes((current) => {
                  const next = setNote(current, detail.runId, value);
                  writeNotes(next);
                  return next;
                });
              }}
              className="mt-1 h-14 w-full resize-none rounded-md border border-border bg-card px-2 py-1.5 text-[11.5px] outline-none focus-visible:ring-1 focus-visible:ring-primary"
            />
          </div>
        ) : null}
        <div className="max-h-[22vh] shrink-0 overflow-auto border-b p-2.5">
          <RailTitle>运行信息</RailTitle>
          {detail && (
            <MetaPanel
              detail={detail}
              onOpenRun={(runId) => void openRun(runId)}
              onCompareRun={(runId) => {
                setCompareTarget(runId);
                setCompareOpen(true);
              }}
            />
          )}
        </div>
        <div className="flex shrink-0 flex-col gap-1.5 p-2.5">
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" className="flex-1" title="重新按当前代码现算" onClick={() => detail && void openRun(detail.runId, true, active)}>
              刷新
            </Button>
            <Button size="sm" variant="outline" className="flex-1" title="复用模型产物，重算所选阶段及其下游（新建一条运行）" onClick={() => void rerun()}>
              重算
            </Button>
            <Button size="sm" variant="outline" className="flex-1" title="冻结为回归 fixture（tests/fixtures/runs）" onClick={() => setFreezeOpen(true)}>
              冻结
            </Button>
          </div>
          <Select value={rerunFrom} onValueChange={setRerunFrom}>
            <SelectTrigger size="sm" className="w-full" title="从哪个阶段重跑">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {rerunOptions(detail).map((stageId) => (
                <SelectItem key={stageId} value={stageId}>
                  {stageId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex gap-1.5">
            <Input placeholder="解方程 2x + 3 = 7" value={question} onChange={(event) => setQuestion(event.target.value)} className="h-8" />
            <Button size="sm" variant="outline" title="脚本化模型，不调用真实模型" onClick={() => void offline()}>
              离线试跑
            </Button>
          </div>
        </div>
      </aside>
      <main className="flex min-w-0 flex-col">
        <TabBar tabs={snapshot.tabs} activeTabId={snapshot.activeTabId} runs={runs} />
        <PinBar
          pins={session?.pins ?? []}
          onCompare={(pin) => void compareWithPin(pin)}
          onRemove={(pin) => {
            const tab = sessionStore.active();
            if (tab) sessionStore.pin(tab.id, pin);
          }}
        />
        {banner.text && (
          <div
            className={cn(
              "mx-3.5 mt-3.5 rounded-md border px-3 py-2 text-xs",
              banner.kind === "error" && "border-red-500/40 bg-red-500/10 text-red-700",
              banner.kind === "loading" && "border-sky-500/40 bg-sky-500/10 text-sky-700",
              banner.kind === "" && "border-border bg-muted/60 text-foreground"
            )}
          >
            {banner.text}
          </div>
        )}
        <div className="m-3.5 min-h-0 flex-1">{content}</div>
      </main>
      {detail ? (
        <SearchDialog
          runId={detail.runId}
          stageId={active.startsWith("__") ? undefined : active}
          source={source}
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          onOpen={(runId, stageId, path) => {
            setSearchOpen(false);
            if (path) jumpPathRef.current = path;
            if (runId !== detail.runId) {
              void openRun(runId, false, stageId || undefined);
            } else if (stageId) {
              void openStage(stageId, detail);
            }
          }}
          onCommand={runCommand}
        />
      ) : null}
      <AlertDialog open={freezeOpen} onOpenChange={setFreezeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>冻结运行</AlertDialogTitle>
            <AlertDialogDescription>把 {detail?.runId} 冻结到 tests/fixtures/runs？</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void freeze()}>冻结</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
