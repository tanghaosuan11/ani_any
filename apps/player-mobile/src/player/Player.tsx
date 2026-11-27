import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Group, Rect } from "@shopify/react-native-skia";
import * as ScreenOrientation from "expo-screen-orientation";
import type { FramePlan, PlaybackEngine } from "@aniany/runtime";
import { Scene, type OpacityMode } from "../skia/backend";
import { Narration } from "../skia/narration";
import { themeForId } from "../theme";
import { PlayerBar, PlayerOverlay } from "./Controls";
import { fitViewport } from "./fit";
import { useLessonAudio } from "./useLessonAudio";
import { usePlayback } from "./usePlayback";

export interface PlayerState {
  engine: PlaybackEngine;
  frame: FramePlan;
  time: number;
  duration: number;
  playing: boolean;
  fps: number;
  decodeMs: number;
  viewport: { width: number; height: number };
}

export interface PlayerHandle {
  play(): void;
  pause(): void;
  toggle(): void;
  seek(ms: number): void;
  replay(): void;
  enterFullscreen(): void;
  exitFullscreen(): void;
}

export interface PlayerProps {
  playable: string;
  autoPlay?: boolean;
  loop?: boolean;
  /** 宿主的外部闸门（切 tab、划出视野）；不改变用户的播放意图。 */
  paused?: boolean;
  initialTime?: number;
  /** none：只要画面；overlay：首帧播放按钮 + 进度线；full：再加播放 / 拖动 / 时钟。 */
  controls?: "none" | "overlay" | "full";
  /** 画面比例；默认取 playable 的 viewport。嵌在固定版式里时写死（如 16/9）。 */
  ratio?: number;
  /** 填满父容器（不再按比例定高）。全屏与自绘版式用。 */
  fill?: boolean;
  /** 允许全屏：进入时锁横屏，退出恢复竖屏。默认 true。 */
  allowFullscreen?: boolean;
  /** 静音旁白（字幕照常显示）。 */
  muted?: boolean;
  onFullscreenChange?(fullscreen: boolean): void;
  themeId?: string;
  opacityMode?: OpacityMode;
  style?: StyleProp<ViewStyle>;
  onEnded?(): void;
  /** 画面上的附加层（HUD、参考图对照），跟随舞台一起缩放/裁切。 */
  overlay?(state: PlayerState): React.ReactNode;
  testID?: string;
}

/** 可嵌入的播放器：默认按 playable 比例定高（竖屏也是同一个比例），全屏时才横屏。 */
export const Player = forwardRef<PlayerHandle, PlayerProps>(function Player(
  {
    playable,
    autoPlay,
    loop,
    paused,
    initialTime,
    controls = "overlay",
    ratio,
    fill = false,
    allowFullscreen = true,
    muted = false,
    onFullscreenChange,
    themeId,
    opacityMode = "layer",
    style,
    onEnded,
    overlay,
    testID,
  },
  ref
): React.JSX.Element {
  const playback = usePlayback({
    playable,
    ...(autoPlay !== undefined ? { autoPlay } : {}),
    ...(loop !== undefined ? { loop } : {}),
    ...(paused !== undefined ? { paused } : {}),
    ...(initialTime !== undefined ? { initialTime } : {}),
    ...(onEnded ? { onEnded } : {}),
  });
  const { engine, frame, time, duration, playing } = playback;
  useLessonAudio({ engine, time, playing: playing && !(paused ?? false), muted });
  const theme = themeForId(themeId ?? engine.document.theme?.id);
  const viewport = engine.viewport ?? { width: 1920, height: 1080 };
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const fit = fitViewport(stage, viewport);
  const background = theme.resolve("canvas.background") ?? "#f7f4ec";
  const aspect = ratio ?? viewport.width / viewport.height;

  const restorePortrait = useCallback(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);
  }, []);

  const enterFullscreen = useCallback(() => {
    if (!allowFullscreen) return;
    setFullscreen(true);
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => undefined);
    onFullscreenChange?.(true);
  }, [allowFullscreen, onFullscreenChange]);

  const exitFullscreen = useCallback(() => {
    setFullscreen(false);
    restorePortrait();
    onFullscreenChange?.(false);
  }, [onFullscreenChange, restorePortrait]);

  // 组件被卸载时也要把方向还回去，避免宿主其它页面卡在横屏。
  useEffect(() => restorePortrait, [restorePortrait]);

  const toViewport = useCallback(
    (x: number, y: number) => (fit ? { x: (x - fit.offsetX) / fit.scale, y: (y - fit.offsetY) / fit.scale } : undefined),
    [fit]
  );

  useImperativeHandle(
    ref,
    () => ({
      play: playback.play,
      pause: playback.pause,
      toggle: playback.toggle,
      seek: playback.seek,
      replay: playback.replay,
      enterFullscreen,
      exitFullscreen,
    }),
    [playback, enterFullscreen, exitFullscreen]
  );

  const state: PlayerState = { engine, frame, time, duration, playing, fps: playback.fps, decodeMs: playback.decodeMs, viewport };
  const controlProps = {
    playing,
    time,
    duration,
    fullscreen,
    onToggle: playback.toggle,
    onSeekRatio: (r: number) => playback.seek(Math.max(0, Math.min(1, r)) * duration),
    ...(allowFullscreen ? { onToggleFullscreen: fullscreen ? exitFullscreen : enterFullscreen } : {}),
  };

  const stageView = (
    <View
      style={[styles.stage, { backgroundColor: background }]}
      onLayout={(e) => setStage(e.nativeEvent.layout)}
      onTouchEnd={(e) => {
        const point = toViewport(e.nativeEvent.locationX, e.nativeEvent.locationY);
        if (point) playback.tap(point);
      }}
    >
      {fit ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Group matrix={[fit.scale, 0, fit.offsetX, 0, fit.scale, fit.offsetY, 0, 0, 1]}>
            <Rect x={0} y={0} width={viewport.width} height={viewport.height} color={background} />
            <Scene scene={engine.scene} {...(engine.ui ? { ui: engine.ui } : {})} frame={frame} theme={theme} opacity={opacityMode} />
            {frame.narration ? <Narration text={frame.narration} theme={theme} uiScale={engine.uiScale} viewport={viewport} /> : null}
          </Group>
        </Canvas>
      ) : null}
      {overlay?.(state)}
      {controls === "none" ? null : <PlayerOverlay {...controlProps} />}
    </View>
  );

  if (fullscreen) {
    return (
      <Modal visible animationType="fade" supportedOrientations={["landscape", "portrait"]} statusBarTranslucent onRequestClose={exitFullscreen}>
        <View style={styles.modal}>
          {stageView}
          {controls === "full" ? <PlayerBar {...controlProps} /> : null}
        </View>
      </Modal>
    );
  }

  return (
    <View style={[fill ? styles.fill : { width: "100%", aspectRatio: aspect }, styles.root, style]} testID={testID}>
      {stageView}
      {controls === "full" ? <PlayerBar {...controlProps} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { overflow: "hidden" },
  fill: { flex: 1 },
  stage: { flex: 1, overflow: "hidden" },
  modal: { flex: 1, backgroundColor: "#0d0f14" },
});
