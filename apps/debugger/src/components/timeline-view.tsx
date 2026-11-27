import { useEffect, useMemo, useRef, useState } from "react";
import type { PlaybackEngine } from "@aniany/runtime";
import type { DebuggerPlayer } from "../debugger-player";
import { Button } from "@/components/ui/button";
import { buildTracks, KIND_CLASS } from "@aniany/debug-core";
import { cn } from "@/lib/utils";

/** compile 阶段的时间轴：节点事件 / 相机 / 旁白三条轨道，点击跳转。 */
export function TimelineView({
  player,
  selection,
  onSelect,
}: {
  player: DebuggerPlayer;
  selection: string | undefined;
  onSelect(id: string | undefined): void;
}): React.JSX.Element | null {
  const engine = player.currentEngine;
  const tracks = useMemo(() => (engine ? buildTracks(engine) : []), [engine]);
  const [open, setOpen] = useState(true);
  const [zoom, setZoom] = useState(1);
  const lineRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!engine) return;
    const duration = Math.max(1, engine.duration);
    const draw = (): void => {
      const line = lineRef.current;
      if (line) line.style.left = `${(engine.state().time / duration) * 100}%`;
    };
    draw();
    player.onFrame(draw);
    return () => undefined;
  }, [engine, player]);

  if (!engine || tracks.length === 0) return null;
  const duration = Math.max(1, engine.duration);

  const seekAt = (clientX: number): void => {
    const area = areaRef.current;
    if (!area) return;
    const rect = area.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    player.seekTo(ratio * duration);
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({ ratio, label: `${formatSeconds((duration * ratio) / 1000)}` }));

  return (
    <div className="shrink-0 rounded-lg border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border px-2 py-1">
        <Button variant="ghost" size="sm" className="h-5 px-1 text-[11px] text-muted-foreground" onClick={() => setOpen((value) => !value)}>
          {open ? "▾" : "▸"} 时间轴
        </Button>
        <span className="text-[10px] text-muted-foreground">
          {tracks.length} 轨 · {formatSeconds(duration / 1000)}
        </span>
        <span className="ml-auto flex items-center gap-1 text-[10px] text-muted-foreground">
          缩放
          {[1, 2, 4].map((value) => (
            <button
              key={value}
              className={cn("rounded px-1", zoom === value ? "bg-primary/10 text-foreground" : "hover:text-foreground")}
              onClick={() => setZoom(value)}
            >
              {value}x
            </button>
          ))}
        </span>
      </div>
      {open ? (
        <div className="max-h-[150px] overflow-auto p-1.5">
          <div className="flex">
            <div className="sticky left-0 z-10 w-[132px] shrink-0 bg-card" />
            <div className="relative h-3 shrink-0" style={{ width: `${zoom * 100}%` }}>
              {ticks.map((tick) => (
                <span key={tick.ratio} className="absolute top-0 -translate-x-1/2 font-mono text-[9px] text-muted-foreground" style={{ left: `${tick.ratio * 100}%` }}>
                  {tick.ratio === 0 ? "" : tick.label}
                </span>
              ))}
            </div>
          </div>
          <div className="flex">
            <div className="sticky left-0 z-10 w-[132px] shrink-0 bg-card">
              {tracks.map((track) => (
                <div
                  key={track.key}
                  className={cn(
                    "flex h-[15px] items-center truncate pr-1 font-mono text-[9.5px] leading-none",
                    track.nodeId && track.nodeId === selection ? "text-primary" : "text-muted-foreground"
                  )}
                  title={track.label}
                >
                  {track.label}
                </div>
              ))}
            </div>
            <div
              ref={areaRef}
              className="relative shrink-0 cursor-crosshair"
              style={{ width: `${zoom * 100}%` }}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                seekAt(event.clientX);
              }}
            >
              {tracks.map((track) => (
                <div key={track.key} className="relative h-[15px]">
                  {track.bars.map((bar, index) => {
                    const left = (bar.start / duration) * 100;
                    const width = Math.max(0.15, ((bar.end - bar.start) / duration) * 100);
                    return (
                      <button
                        key={index}
                        title={bar.label}
                        className={cn(
                          "absolute top-[3px] h-[9px] rounded-[2px] opacity-70 hover:opacity-100",
                          KIND_CLASS[bar.kind] ?? "bg-slate-400/70",
                          track.nodeId && track.nodeId === selection && "ring-1 ring-primary/60"
                        )}
                        style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          player.seekTo(bar.start);
                          if (track.nodeId) onSelect(track.nodeId);
                        }}
                      />
                    );
                  })}
                </div>
              ))}
              <div ref={lineRef} className="pointer-events-none absolute inset-y-0 w-px bg-primary" />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function formatSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
