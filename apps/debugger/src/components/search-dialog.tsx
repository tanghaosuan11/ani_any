import { useEffect, useMemo, useRef, useState } from "react";
import type { CommandDescriptor } from "@aniany/debug-contracts";
import { data } from "../data/client";
import type { SourceKind } from "../data/client";
import { errorOf } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Muted } from "./common";

interface SearchHit {
  runId: string;
  stageId: string;
  path: string;
  preview: string;
  question?: string;
}

interface SearchResponse {
  hits: SearchHit[];
  scanned: number;
  query: string;
}

/** 命令白名单：只暴露适合在面板里执行的系统命令。 */
const COMMAND_WHITELIST = new Set(["graph.read", "stage.impact", "run.recompute", "run.freeze", "run.recall"]);
const NEEDS_STAGE = new Set(["stage.impact", "run.recall"]);

/** ⌘K 面板：搜索阶段产物 + 执行系统命令（与 agent 同一份命令表）。 */
export function SearchDialog({
  runId,
  stageId,
  source,
  open,
  onClose,
  onOpen,
  onCommand,
}: {
  runId: string;
  stageId?: string;
  source?: SourceKind;
  open: boolean;
  onClose(): void;
  onOpen(runId: string, stageId: string, path?: string): void;
  onCommand?(id: string, args: Record<string, unknown>): void;
}): React.JSX.Element | null {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<"run" | "all">("run");
  const [deep, setDeep] = useState(false);
  const [commands, setCommands] = useState<CommandDescriptor[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setResult(null);
    setError(null);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void data
      .commands()
      .then((next) => {
        if (!cancelled) setCommands(next);
      })
      .catch(() => {
        if (!cancelled) setCommands([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const visibleCommands = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return commands.filter(
      (command) =>
        COMMAND_WHITELIST.has(command.id) &&
        (!NEEDS_STAGE.has(command.id) || stageId) &&
        (!trimmed || command.title.toLowerCase().includes(trimmed) || command.id.toLowerCase().includes(trimmed))
    );
  }, [commands, query, stageId]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResult(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      const request =
        scope === "run"
          ? data.searchRun<SearchResponse>(runId, trimmed, source)
          : data.searchAll<SearchResponse>(trimmed, deep, source);
      void request
        .then((next) => {
          if (!cancelled) {
            setResult(next);
            setError(null);
          }
        })
        .catch((cause: unknown) => {
          if (!cancelled) setError(errorOf(cause));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, runId, scope, deep, source]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const grouped = useMemo(() => {
    const map = new Map<string, SearchHit[]>();
    for (const hit of result?.hits ?? []) {
      const key = scope === "run" ? hit.stageId || "(运行信息)" : `${hit.runId}::${hit.question ?? ""}`;
      const list = map.get(key) ?? [];
      list.push(hit);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [result, scope]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 pt-[12vh]" onPointerDown={onClose}>
      <div
        className="flex max-h-[68vh] w-[680px] max-w-[94vw] flex-col rounded-xl border border-border bg-card shadow-2xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="border-b border-border p-2.5">
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={scope === "run" ? "搜索这次运行的所有阶段产物" : "搜索所有运行的标题与 compile 产物"}
            className="h-9"
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-muted-foreground">
            <div className="inline-flex overflow-hidden rounded-md border border-border">
              <button
                className={`px-2 py-0.5 ${scope === "run" ? "bg-primary/10 text-primary" : "hover:bg-accent"}`}
                onClick={() => setScope("run")}
              >
                当前 run
              </button>
              <button
                className={`px-2 py-0.5 ${scope === "all" ? "bg-primary/10 text-primary" : "hover:bg-accent"}`}
                onClick={() => {
                  setScope("all");
                  setDeep(false);
                }}
              >
                全部 run
              </button>
            </div>
            {scope === "all" ? (
              <label className="inline-flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={deep} onChange={(event) => setDeep(event.target.checked)} />
                深度扫描 compile 产物（约 40 条 run，稍慢）
              </label>
            ) : null}
            {result ? <span>命中 {result.hits.length} · 扫了 {result.scanned} 个阶段</span> : null}
            {loading ? <span>搜索中…</span> : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-2">
          {visibleCommands.length > 0 && (
            <div className="mb-2">
              <div className="mb-1 px-1 text-[10px] uppercase tracking-wider text-muted-foreground">命令</div>
              {visibleCommands.map((command) => (
                <button
                  key={command.id}
                  className="flex w-full items-baseline gap-2 rounded px-2 py-1 text-left hover:bg-accent/60"
                  onClick={() => onCommand?.(command.id, { runId, ...(stageId ? { stageId } : {}) })}
                >
                  <span className="text-[11.5px]">{command.title}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{command.id}</span>
                </button>
              ))}
            </div>
          )}
          {error ? <div className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11.5px] text-destructive">{error}</div> : null}
          {!error && query.trim().length >= 2 && !loading && (result?.hits.length ?? 0) === 0 ? (
            <Muted className="px-1 py-2">
              没有命中{scope === "all" ? "（勾选「深度扫描」再查 compile 产物）" : "。playable 字符串不参与搜索（命中也没有定位价值）"}。
            </Muted>
          ) : null}
          {grouped.map(([key, hits]) => {
            const first = hits[0]!;
            const label = scope === "run" ? first.stageId || "(运行信息)" : `${first.runId.slice(-10)} · ${first.question ?? ""}`;
            return (
              <div key={key} className="mb-2">
                <div className="mb-1 flex items-center gap-2 px-1">
                  <button className="truncate text-[11px] font-medium text-primary hover:underline" onClick={() => onOpen(first.runId, first.stageId, first.path)}>
                    {label}
                  </button>
                  <span className="text-[10px] text-muted-foreground">{hits.length} 条</span>
                </div>
                {hits.map((hit, index) => (
                  <button
                    key={`${hit.runId}:${hit.stageId}:${hit.path}:${index}`}
                    className="block w-full rounded px-2 py-1 text-left hover:bg-accent/60"
                    title={hit.path}
                    onClick={() => onOpen(hit.runId, hit.stageId, hit.path)}
                  >
                    <div className="truncate font-mono text-[10.5px] text-muted-foreground">
                      {hit.stageId ? `${hit.stageId} · ` : ""}
                      {hit.path}
                    </div>
                    <div className="truncate text-[11.5px] text-foreground">{hit.preview}</div>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
