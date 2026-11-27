import { useEffect, useMemo, useState } from "react";
import { data } from "../data/client";
import type { RunDetail, StageDetail } from "../types";
import { PlayerView } from "./player-view";
import { errorOf } from "@/lib/utils";
import { Muted } from "./common";

const CHANNEL = "aniany.debugger.sync";

function parseHash(): { runId?: string; stage?: string; time?: number } {
  const params = new URLSearchParams(location.hash.replace(/^#/, ""));
  const time = Number(params.get("t"));
  return {
    runId: params.get("run") ?? undefined,
    stage: params.get("stage") ?? undefined,
    ...(Number.isFinite(time) && time > 0 ? { time } : {}),
  };
}

function playableOf(stage: StageDetail): string | undefined {
  const payload = stage.envelope?.payload;
  if (!payload || typeof payload !== "object") return undefined;
  const value = (payload as { playable?: unknown }).playable;
  return typeof value === "string" ? value : undefined;
}

/** 只读弹窗：只有画布 + 时间轴，通过 BroadcastChannel 跟主窗口同步播放头。 */
export function EmbedView(): React.JSX.Element {
  const hash = useMemo(parseHash, []);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [stage, setStage] = useState<StageDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const runId = hash.runId;
    const stageId = hash.stage;
    if (!runId || !stageId) {
      setError("缺少 run 或 stage 参数");
      return;
    }
    void Promise.all([data.openRun(runId), data.openStage(runId, stageId)])
      .then(([nextDetail, nextStage]) => {
        setDetail(nextDetail);
        setStage(nextStage);
      })
      .catch((cause: unknown) => setError(errorOf(cause)));
  }, [hash.runId, hash.stage]);

  const playable = stage ? playableOf(stage) : undefined;

  useEffect(() => {
    if (!playable) return;
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel(CHANNEL);
    } catch {
      return;
    }
    channel.onmessage = (event: MessageEvent<{ type?: string; time?: number }>) => {
      if (event.data?.type === "time" && typeof event.data.time === "number") {
        window.dispatchEvent(new CustomEvent("aniany:sync-time", { detail: event.data.time }));
      }
    };
    return () => channel?.close();
  }, [playable]);

  return (
    <div className="flex h-screen flex-col bg-background p-2">
      {error ? <Muted className="p-2">{error}</Muted> : null}
      {!playable && !error ? <Muted className="p-2">加载画布…</Muted> : null}
      {playable ? (
        <>
          <div className="mb-1 flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">{detail?.runId}</span>
            <span className="truncate">{detail?.meta?.question}</span>
          </div>
          <div className="min-h-0 flex-1">
            <PlayerView
              playable={playable}
              selection={undefined}
              initialTime={hash.time}
              onBundle={() => undefined}
              onSelect={() => undefined}
              syncTime
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
