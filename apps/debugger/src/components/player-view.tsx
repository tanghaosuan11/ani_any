import { useEffect, useRef, useState } from "react";
import { DownloadIcon, Maximize2Icon, PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { data } from "../data/client";
import { OverlayLayer } from "../overlay-layer";
import { TimelineView } from "./timeline-view";
import { DebuggerPlayer, type Beat, type InteractionResult } from "../debugger-player";
import { errorOf } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface PlayerBundle {
  player: DebuggerPlayer;
  overlay: OverlayLayer | undefined;
}

const RATES = [0.5, 1, 1.5, 2];

export function PlayerView({
  playable,
  selection,
  initialTime,
  onBundle,
  onSelect,
  onTime,
  syncTime,
  runId,
  onError,
}: {
  playable: string;
  selection: string | undefined;
  initialTime?: number;
  onBundle(bundle: PlayerBundle | null): void;
  onSelect(id: string | undefined): void;
  onTime?(ms: number): void;
  /** 弹窗模式：接收主窗口广播的播放头。 */
  syncTime?: boolean;
  /** 给「导出当前时刻 PNG」用；缺省时不显示导出按钮。 */
  runId?: string;
  onError?(message: string): void;
}) {
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const bundleRef = useRef<PlayerBundle | null>(null);
  const [playing, setPlaying] = useState(false);
  const [clock, setClock] = useState("0:00 / 0:00");
  const [scrub, setScrub] = useState(0);
  const [scrubMax, setScrubMax] = useState(1);
  const [beats, setBeats] = useState<Beat[]>([]);
  const [beatValue, setBeatValue] = useState("");
  const [rate, setRate] = useState("1");
  const [layers, setLayers] = useState({ layout: false, camera: false, hit: false });
  const [instance, setInstance] = useState<DebuggerPlayer | null>(null);
  const [exporting, setExporting] = useState(false);
  const [interactions, setInteractions] = useState<InteractionResult[]>([]);
  const [zoom, setZoom] = useState(1);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  useEffect(() => {
    const stageWrap = stageWrapRef.current;
    const stage = stageRef.current;
    if (!stageWrap || !stage) return;
    const player = new DebuggerPlayer(stageWrap, stage, {
      setPlaying,
      setClock,
      setScrub,
      setScrubMax,
      setBeats,
      setBeatValue,
      setInteractions,
      setZoom,
    });
    player.load(playable);
    if (initialTime && initialTime > 0) player.seekTo(initialTime);
    setInstance(player);
    const engine = player.currentEngine;
    let overlay: OverlayLayer | undefined;
    if (engine) {
      overlay = new OverlayLayer(stage, engine);
      player.onFrame(() => overlay?.update());
    }
    if (onTime) player.onFrame((current) => onTime(current.state().time));
    const onSync = (event: Event): void => {
      const time = (event as CustomEvent<number>).detail;
      if (typeof time === "number") player.seekTo(time);
    };
    if (syncTime) window.addEventListener("aniany:sync-time", onSync);
    const bundle: PlayerBundle = { player, overlay };
    bundleRef.current = bundle;
    onBundle(bundle);
    return () => {
      if (syncTime) window.removeEventListener("aniany:sync-time", onSync);
      onBundle(null);
      bundleRef.current = null;
      setInstance(null);
      overlay?.destroy();
      player.destroy();
    };
    // onBundle 是父组件的 setState，引用稳定
  }, [playable]);

  useEffect(() => {
    bundleRef.current?.overlay?.setSelection(selection);
  }, [selection]);

  useEffect(() => {
    bundleRef.current?.overlay?.setOptions(layers);
  }, [layers]);

  const pickAt = (event: React.PointerEvent): void => {
    if (event.button !== 0 || event.altKey) return;
    const overlay = bundleRef.current?.overlay;
    if (!overlay) return;
    onSelect(overlay.pick(event.clientX, event.clientY));
  };

  const player = (): DebuggerPlayer | undefined => bundleRef.current?.player;

  const exportFrame = async (): Promise<void> => {
    if (!runId) return;
    const at = Math.round(bundleRef.current?.player.currentEngine?.state().time ?? 0);
    setExporting(true);
    try {
      const response = await fetch(data.frameUrl(runId, at));
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${response.status}`);
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `${runId}-${at}ms.png`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      onError?.(`导出帧失败：${errorOf(error)}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5">
      <div ref={stageWrapRef} className="relative min-h-0 flex-1 overflow-hidden rounded-md border bg-muted/60">
        <div ref={stageRef} className="absolute left-0 top-0 origin-top-left" onPointerDown={pickAt} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2 py-1.5">
        <Button variant="outline" size="icon-sm" title="播放/暂停（空格）" className={playing ? "text-emerald-600" : undefined} onClick={() => player()?.toggle()}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </Button>
        <Button variant="outline" size="icon-sm" title="上一拍（[）" onClick={() => player()?.stepBeat(-1)}>
          <SkipBackIcon />
        </Button>
        <Button variant="outline" size="icon-sm" title="下一拍（]）" onClick={() => player()?.stepBeat(1)}>
          <SkipForwardIcon />
        </Button>
        <input
          type="range"
          min={0}
          max={scrubMax}
          step={10}
          value={scrub}
          onPointerDown={() => player()?.beginScrub()}
          onPointerUp={() => player()?.endScrub()}
          onChange={(event) => player()?.seekTo(Number(event.target.value))}
          className="min-w-40 flex-1 accent-primary"
        />
        <span className="min-w-24 rounded bg-card px-1.5 py-0.5 text-center font-mono text-[11px] text-muted-foreground tabular-nums">{clock}</span>
        <Select value={beatValue} onValueChange={(value) => player()?.seekTo(Number(value))}>
          <SelectTrigger size="sm" className="w-44">
            <SelectValue placeholder="按拍跳转" />
          </SelectTrigger>
          <SelectContent>
            {beats.map((beat) => (
              <SelectItem key={beat.key} value={String(beat.at)}>
                {beat.key}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={rate}
          onValueChange={(value) => {
            setRate(value);
            player()?.setRate(Number(value));
          }}
        >
          <SelectTrigger size="sm" className="w-20">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RATES.map((value) => (
              <SelectItem key={value} value={String(value)}>
                {value}x
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {runId ? (
          <Button variant="outline" size="icon-sm" title="导出当前时刻 PNG" disabled={exporting} onClick={() => void exportFrame()}>
            <DownloadIcon />
          </Button>
        ) : null}
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            title="缩小（⌘/Ctrl+滚轮）"
            onClick={() => player()?.zoomAt(1 / 1.25)}
          >
            <ZoomOutIcon />
          </Button>
          <button
            className="w-9 text-center font-mono text-[10px] text-muted-foreground hover:text-foreground"
            title="点击复位到适应画布"
            onClick={() => player()?.resetView()}
          >
            {Math.round(zoom * 100)}%
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="放大（⌘/Ctrl+滚轮）"
            onClick={() => player()?.zoomAt(1.25)}
          >
            <ZoomInIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" title="适应画布（Alt+拖动或中键拖动平移）" onClick={() => player()?.resetView()}>
            <Maximize2Icon />
          </Button>
        </div>
        <div className="flex items-center gap-2.5 text-[11px] text-muted-foreground">
          <LayerToggle label="布局" checked={layers.layout} onChange={(layout) => setLayers((prev) => ({ ...prev, layout }))} />
          <LayerToggle label="相机" checked={layers.camera} onChange={(camera) => setLayers((prev) => ({ ...prev, camera }))} />
          <LayerToggle label="命中" checked={layers.hit} onChange={(hit) => setLayers((prev) => ({ ...prev, hit }))} />
        </div>
      </div>
      {interactions.length > 0 ? (
        <div className="flex shrink-0 flex-col gap-0.5 rounded-md border border-border bg-muted/30 px-2 py-1 text-[10.5px]">
          {interactions.slice(-3).map((event) => (
            <div key={`${event.at}-${event.id}`} className="flex items-center gap-2">
              <span className="w-11 shrink-0 font-mono text-muted-foreground tabular-nums">{(event.at / 1000).toFixed(1)}s</span>
              <span className="font-mono text-muted-foreground">{event.id}</span>
              <span className="text-muted-foreground">{event.kind}</span>
              {event.correct !== undefined ? (
                <span className={event.correct ? "text-emerald-700" : "text-red-600"}>{event.correct ? "正确" : "错误"}</span>
              ) : null}
              {event.detail ? (
                <span className="truncate text-muted-foreground" title={event.detail}>
                  {event.detail}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {instance ? <TimelineView player={instance} selection={selection} onSelect={onSelect} /> : null}
    </div>
  );
}

function LayerToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1 select-none">
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} className="size-3.5" />
      {label}
    </label>
  );
}
