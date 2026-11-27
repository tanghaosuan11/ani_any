import { useEffect, useMemo, useRef, useState } from "react";
import type { RunDetail, RunSummary, StageDetail } from "@/types";
import { data } from "../data/client";
import { errorOf } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ErrorBox, Muted } from "./common";
import { PlayerView, type PlayerBundle } from "./player-view";

function playableOf(stage: StageDetail | null): string | undefined {
  const payload = stage?.envelope?.payload;
  if (!payload || typeof payload !== "object") return undefined;
  const value = (payload as { playable?: unknown }).playable;
  return typeof value === "string" ? value : undefined;
}

/** 并排对比：两条 run 的 compile 同屏播放，右侧跟随左侧播放头。 */
export function CompareView({
  current,
  runs,
  initialOther,
  onClose,
  onError,
}: {
  current: RunDetail;
  runs: readonly RunSummary[];
  initialOther?: string;
  onClose(): void;
  onError(message: string): void;
}) {
  const others = useMemo(() => {
    const list = runs.filter((run) => run.runId !== current.runId);
    // 来源运行可能是只有模型产物的旧 run（没有 playable，不在运行列表里），仍允许对比。
    if (initialOther && initialOther !== current.runId && !list.some((run) => run.runId === initialOther)) {
      list.unshift({ runId: initialOther, question: "(来源运行)", status: "", source: "", createdAt: "" });
    }
    return list;
  }, [runs, current.runId, initialOther]);
  const [other, setOther] = useState(
    initialOther && others.some((run) => run.runId === initialOther) ? initialOther : (others[0]?.runId ?? "")
  );
  const [leftStage, setLeftStage] = useState<StageDetail | null>(null);
  const [otherStage, setOtherStage] = useState<StageDetail | null>(null);
  const [otherDetail, setOtherDetail] = useState<RunDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sync, setSync] = useState(true);
  const leftRef = useRef<PlayerBundle | null>(null);
  const rightRef = useRef<PlayerBundle | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void Promise.all([
      data.openStage(current.runId, "compile"),
      other ? data.openStage(other, "compile") : Promise.resolve(null),
      other ? data.openRun(other) : Promise.resolve(null),
    ])
      .then(([left, rightStage, rightDetail]) => {
        if (cancelled) return;
        setLeftStage(left);
        setOtherStage(rightStage);
        setOtherDetail(rightDetail);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(errorOf(cause));
        onError(`并排对比加载失败：${errorOf(cause)}`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [current.runId, other, onError]);

  const leftPlayable = playableOf(leftStage);
  const rightPlayable = playableOf(otherStage);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">并排对比</h2>
        <span className="font-mono text-[11px] text-muted-foreground">{current.runId.slice(-8)}</span>
        <span className="text-muted-foreground">↔</span>
        <Select value={other} onValueChange={setOther}>
          <SelectTrigger size="sm" className="w-80">
            <SelectValue placeholder="选择对比运行" />
          </SelectTrigger>
          <SelectContent>
            {others.map((run) => (
              <SelectItem key={run.runId} value={run.runId}>
                {run.runId} — {run.question.slice(0, 30)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground select-none">
          <Checkbox checked={sync} onCheckedChange={(value) => setSync(value === true)} className="size-3.5" />
          右侧跟随左侧播放头
        </label>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose}>
          关闭
        </Button>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && <Muted>加载两边的 compile 产物…</Muted>}
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2">
        <div className="min-h-0 rounded-xl border border-border bg-card p-2">
          {leftPlayable ? (
            <PlayerView
              playable={leftPlayable}
              selection={undefined}
              onBundle={(bundle) => {
                leftRef.current = bundle;
              }}
              onSelect={() => undefined}
              onTime={(ms) => {
                if (sync) rightRef.current?.player.seekTo(ms);
              }}
              runId={current.runId}
              onError={onError}
            />
          ) : (
            <Muted>当前运行没有 compile 产物。</Muted>
          )}
        </div>
        <div className="min-h-0 rounded-xl border border-border bg-card p-2">
          {rightPlayable ? (
            <PlayerView
              playable={rightPlayable}
              selection={undefined}
              onBundle={(bundle) => {
                rightRef.current = bundle;
              }}
              onSelect={() => undefined}
              runId={other}
              onError={onError}
            />
          ) : (
            <Muted>{otherDetail ? "对比运行没有 compile 产物。" : "选择一条运行。"}</Muted>
          )}
        </div>
      </div>
    </div>
  );
}
