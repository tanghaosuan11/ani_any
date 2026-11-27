import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlaybackEngine, buildFrame, hitTest, type FramePlan } from "@aniany/runtime";
import { settle } from "./playhead";

export interface PlaybackOptions {
  playable: string;
  /** 默认 false：先停在 initialTime，等用户点播放。 */
  autoPlay?: boolean;
  loop?: boolean;
  /** 宿主外部闸门（切 tab / 划出视野），不改变用户的播放意图。 */
  paused?: boolean;
  initialTime?: number;
  onEnded?(): void;
}

export interface Playback {
  engine: PlaybackEngine;
  frame: FramePlan;
  time: number;
  duration: number;
  playing: boolean;
  fps: number;
  decodeMs: number;
  play(): void;
  pause(): void;
  toggle(): void;
  seek(ms: number): void;
  replay(): void;
  /** 展开交互后 engine 状态变了、时间没变，用它触发重绘。 */
  invalidate(): void;
  /** 舞台坐标（视口像素）上的点击：命中区域由 compile 给出，展开状态归 runtime。 */
  tap(point: { x: number; y: number }): void;
}

/**
 * 播放状态的唯一持有者。时间轴推进用 `tick`（保留手动展开的交互），
 * 拖动 / 重播用 `seek`（回到时间轴驱动的画面）。
 */
export function usePlayback({
  playable,
  autoPlay = false,
  loop = false,
  paused = false,
  initialTime = 0,
  onEnded,
}: PlaybackOptions): Playback {
  const { engine, decodeMs } = useMemo(() => {
    const started = Date.now();
    const instance = new PlaybackEngine(playable);
    // 首帧直接落在海报时间；initialTime 只在换 playable 时读一次。
    instance.seek(initialTime);
    return { engine: instance, decodeMs: Date.now() - started };
  }, [playable]);

  const [time, setTime] = useState(initialTime);
  const [playing, setPlaying] = useState(autoPlay);
  const [fps, setFps] = useState(0);
  const [revision, setRevision] = useState(0);

  const timeRef = useRef(time);
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  const commit = useCallback((ms: number) => {
    timeRef.current = ms;
    setTime(ms);
  }, []);

  const seek = useCallback(
    (ms: number) => {
      engine.seek(ms);
      commit(engine.position);
    },
    [engine, commit]
  );

  // 换课件：重新等用户点播放。
  useEffect(() => {
    commit(engine.position);
    setPlaying(autoPlay);
  }, [engine, autoPlay, commit]);

  useEffect(() => {
    if (!playing || paused) return;
    let raf = 0;
    let last = Date.now();
    let since = last;
    let frames = 0;
    const tick = (): void => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      frames++;
      if (now - since >= 500) {
        setFps(Math.round((frames * 1000) / (now - since)));
        frames = 0;
        since = now;
      }
      engine.tick(dt);
      const next = settle(engine.position, engine.duration, loop);
      if (next.time !== engine.position) engine.seek(next.time);
      commit(next.time);
      if (next.ended) {
        setPlaying(false);
        onEndedRef.current?.();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, paused, loop, engine, commit]);

  const play = useCallback(() => {
    if (engine.position >= engine.duration) seek(0);
    setPlaying(true);
  }, [engine, seek]);

  const pause = useCallback(() => setPlaying(false), []);
  const toggle = useCallback(() => (playing ? setPlaying(false) : play()), [playing, play]);
  const replay = useCallback(() => {
    seek(0);
    setPlaying(true);
  }, [seek]);
  const invalidate = useCallback(() => setRevision((v) => v + 1), []);

  const tap = useCallback(
    (point: { x: number; y: number }) => {
      const hit = hitTest(engine, point);
      if (!hit) return;
      engine.toggleInteraction(hit.interactionId);
      invalidate();
    },
    [engine, invalidate]
  );

  const frame = useMemo(() => buildFrame(engine), [engine, time, revision]);

  return {
    engine,
    frame,
    time,
    duration: engine.duration,
    playing,
    fps,
    decodeMs,
    play,
    pause,
    toggle,
    seek,
    replay,
    invalidate,
    tap,
  };
}
