import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { WebView as WebViewBase, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";
import * as ScreenOrientation from "expo-screen-orientation";
import { PlayerBar, PlayerOverlay } from "../player/Controls";
import { EMBED_HTML } from "./embed-html";

/**
 * react-native-webview@14 的 d.ts 把 props 声明成 `WebViewProps & undefined`，TS 6 下算成 `never`；
 * 这里按运行时的真实签名重建，上游修好后删掉。
 */
interface WebViewHandle {
  postMessage(message: string): void;
  injectJavaScript(script: string): void;
}

const WebView = WebViewBase as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebViewHandle> }
>;

/** 画面由 `apps/player-web` 的内嵌入口画，控件与全屏留在 RN。 */
export interface WebPlayerState {
  time: number;
  duration: number;
  playing: boolean;
  /** rAF 回调频率（≈ 屏幕刷新率，不代表上屏帧率；对比用）。 */
  fps: number;
  /** 每帧 `renderer.render()` 的耗时（指数平滑，ms）——这是 Web 端真正的绘制成本。 */
  renderMs: number;
  /** 解码 + 建树耗时（ms）。 */
  decodeMs: number;
  nodes: number;
  narrations: number;
  /** 内嵌页面的构建版本（改 renderer-web 后忘了重新生成 embed 时，这个数会和预期不一致）。 */
  embedVersion: string;
  /** 冷启动：组件挂载 → 首帧回调（含 WebView 初始化 + HTML 解析 + 解码 + 挂载 + 首帧渲染）。 */
  firstFrameMs: number;
  /** 页面内：load 命令 → 首帧渲染完成（不含 WebView 初始化）。 */
  loadMs: number;
  viewport: { width: number; height: number };
}

export interface WebPlayerHandle {
  play(): void;
  pause(): void;
  toggle(): void;
  seek(ms: number): void;
  replay(): void;
  enterFullscreen(): void;
  exitFullscreen(): void;
}

export interface WebPlayerProps {
  playable: string;
  autoPlay?: boolean;
  loop?: boolean;
  /** 宿主的外部闸门（切 tab、划出视野），不改变用户的播放意图。 */
  paused?: boolean;
  initialTime?: number;
  controls?: "none" | "overlay" | "full";
  ratio?: number;
  fill?: boolean;
  allowFullscreen?: boolean;
  onFullscreenChange?(fullscreen: boolean): void;
  onEnded?(): void;
  /** 画面上的附加层（HUD、参考图对照），与 Skia 版同位置。 */
  overlay?(state: WebPlayerState): React.ReactNode;
  /** 画面底色（WebView 未加载完 / 出现留白时的底色）。 */
  background?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const EMPTY: WebPlayerState = {
  time: 0,
  duration: 0,
  playing: false,
  fps: 0,
  renderMs: 0,
  decodeMs: 0,
  nodes: 0,
  narrations: 0,
  embedVersion: "",
  firstFrameMs: 0,
  loadMs: 0,
  viewport: { width: 1920, height: 1080 },
};

export const WebPlayer = forwardRef<WebPlayerHandle, WebPlayerProps>(function WebPlayer(
  {
    playable,
    autoPlay = false,
    loop = false,
    paused = false,
    initialTime = 0,
    controls = "overlay",
    ratio,
    fill = false,
    allowFullscreen = true,
    onFullscreenChange,
    onEnded,
    overlay,
    background = "#f7f4ec",
    style,
    testID,
  },
  ref
): React.JSX.Element {
  const webview = useRef<WebViewHandle>(null);
  const ready = useRef(false);
  const mountedAt = useRef(Date.now());
  const [state, setState] = useState<WebPlayerState>(EMPTY);
  const [fullscreen, setFullscreen] = useState(false);

  const send = useCallback((command: unknown) => {
    if (!ready.current) return;
    webview.current?.postMessage(JSON.stringify(command));
  }, []);

  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  // 换课件：引擎在页面里重建，状态回到首帧。
  useEffect(() => {
    setState((prev) => ({ ...EMPTY, viewport: prev.viewport }));
    send({ type: "load", playable, autoPlay, loop, initialTime });
  }, [playable, autoPlay, loop, initialTime, send]);

  useEffect(() => {
    send({ type: "paused", value: paused });
  }, [paused, send]);

  const onMessage = useCallback(
    (event: WebViewMessageEvent): void => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(event.nativeEvent.data) as Record<string, unknown>;
      } catch {
        return;
      }
      switch (message.type) {
        case "ready":
          ready.current = true;
          setState((prev) => ({ ...prev, embedVersion: String(message.version ?? "") }));
          send({ type: "paused", value: paused });
          send({ type: "load", playable, autoPlay, loop, initialTime });
          return;
        case "loaded":
          setState((prev) => ({
            ...prev,
            time: initialTime,
            duration: Number(message.duration ?? 0),
            decodeMs: Number(message.decodeMs ?? 0),
            loadMs: Number(message.loadMs ?? 0),
            nodes: Number(message.nodes ?? 0),
            narrations: Number(message.narrations ?? 0),
            // 冷启动只记第一次（换课件不重置，那是页面内装载）。
            firstFrameMs: prev.firstFrameMs > 0 ? prev.firstFrameMs : Date.now() - mountedAt.current,
            viewport: (message.viewport as WebPlayerState["viewport"] | undefined) ?? prev.viewport,
          }));
          return;
        case "state":
          setState((prev) => ({
            ...prev,
            time: Number(message.time ?? prev.time),
            duration: Number(message.duration ?? prev.duration),
            playing: Boolean(message.playing),
            fps: Number(message.fps ?? prev.fps),
            renderMs: Number(message.renderMs ?? prev.renderMs),
          }));
          return;
        case "playing":
          setState((prev) => ({ ...prev, playing: Boolean(message.playing) }));
          return;
        case "ended":
          setState((prev) => ({ ...prev, playing: false }));
          onEndedRef.current?.();
          return;
        default:
          return;
      }
    },
    [autoPlay, initialTime, loop, paused, playable, send]
  );

  const play = useCallback(() => {
    send({ type: "play" });
    setState((prev) => ({ ...prev, playing: true }));
  }, [send]);

  const pause = useCallback(() => {
    send({ type: "pause" });
    setState((prev) => ({ ...prev, playing: false }));
  }, [send]);

  const toggle = useCallback(() => {
    if (state.playing) pause();
    else play();
  }, [pause, play, state.playing]);

  const seek = useCallback(
    (ms: number) => {
      send({ type: "seek", time: ms });
      setState((prev) => ({ ...prev, time: ms }));
    },
    [send]
  );

  const replay = useCallback(() => {
    seek(0);
    play();
  }, [play, seek]);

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

  useEffect(() => restorePortrait, [restorePortrait]);

  useImperativeHandle(
    ref,
    () => ({ play, pause, toggle, seek, replay, enterFullscreen, exitFullscreen }),
    [play, pause, toggle, seek, replay, enterFullscreen, exitFullscreen]
  );

  const aspect = ratio ?? state.viewport.width / state.viewport.height;
  const controlProps = {
    playing: state.playing,
    time: state.time,
    duration: state.duration,
    fullscreen,
    onToggle: toggle,
    onSeekRatio: (r: number) => seek(Math.max(0, Math.min(1, r)) * state.duration),
    ...(allowFullscreen ? { onToggleFullscreen: fullscreen ? exitFullscreen : enterFullscreen } : {}),
  };

  const stageView = (
    <View style={[styles.stage, { backgroundColor: background }]}>
      <WebView
        ref={webview}
        source={{ html: EMBED_HTML }}
        originWhitelist={["*"]}
        onMessage={onMessage}
        javaScriptEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        androidLayerType="hardware"
        webviewDebuggingEnabled={__DEV__}
        style={styles.webview}
        containerStyle={styles.webview}
      />
      {overlay?.(state)}
      {controls === "none" ? null : <PlayerOverlay {...controlProps} />}
    </View>
  );

  // 不用 Modal：换父节点会重建原生视图、WebView 重载；只换样式，占满屏幕由宿主让出布局。
  return (
    <View
      style={[fullscreen || fill ? styles.fill : { width: "100%", aspectRatio: aspect }, styles.root, style]}
      testID={testID}
    >
      {stageView}
      {controls === "full" ? <PlayerBar {...controlProps} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { overflow: "hidden" },
  fill: { flex: 1 },
  stage: { flex: 1, overflow: "hidden" },
  webview: { flex: 1, backgroundColor: "transparent" },
});
