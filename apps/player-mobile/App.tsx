import React, { useMemo, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CASES, type MobileCase } from "./src/fixtures";
import { HISTORY_REFERENCE } from "./src/fixtures/history-reference";
import { Player, type PlayerState } from "./src/player";
import { RENDERER, RENDERER_TAG } from "./src/renderer";
import { ExplanationScreen } from "./src/screens/ExplanationScreen";
import { preflight } from "./src/skia/preflight";
import { WebPlayer, type WebPlayerState } from "./src/webview";

/** 默认 WebView 播放器；`EXPO_PUBLIC_RENDERER=skia` 打 Skia 版做真机 A/B。 */

/** Web 参考图（同一份 playable 在 Web 渲染器上的截图），用来在手机上叠加对比。 */
const REFERENCE: Record<string, number> = {
  probe: require("./assets/reference/probe.png"),
  formulas: require("./assets/reference/formulas.png"),
  lesson: require("./assets/reference/lesson.png"),
  ...HISTORY_REFERENCE,
};

function SkiaHud({ state, item }: { state: PlayerState; item: MobileCase }): React.JSX.Element {
  const report = useMemo(() => preflight([state.engine.scene, state.engine.ui]), [state.engine]);
  const narration = useMemo(() => state.engine.document.timeline.filter((entry) => entry.kind === "narration").length, [state.engine]);
  return (
    <View style={styles.hud} pointerEvents="none">
      <Text style={styles.hudText}>
        {item.title} · {state.time.toFixed(0)}/{state.duration} ms · {state.fps} fps · {report.nodes} 节点 · 解码 {state.decodeMs} ms
      </Text>
      <Text style={styles.hudText}>
        Skia · {narration > 0 ? `旁白 ${narration} 句` : "无旁白"}
        {report.unsupported.length > 0 ? ` · 未实现 ${report.unsupported.map((u) => `${u.feature}×${u.count}`).join("、")}` : ""}
      </Text>
    </View>
  );
}

function WebHud({ state, item }: { state: WebPlayerState; item: MobileCase }): React.JSX.Element {
  return (
    <View style={styles.hud} pointerEvents="none">
      <Text style={styles.hudText}>
        {item.title} · {state.time.toFixed(0)}/{state.duration} ms · {state.fps} fps · 渲染 {state.renderMs.toFixed(2)} ms · {state.nodes} 节点
      </Text>
      <Text style={styles.hudText}>
        WebView v{state.embedVersion || "?"} · 首帧 {state.firstFrameMs} ms · 装载 {state.loadMs} ms · 解码 {state.decodeMs} ms ·{" "}
        {state.narrations > 0 ? `旁白 ${state.narrations} 句` : "无旁白"}
      </Text>
    </View>
  );
}

export default function App(): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState<"player" | "explain">("player");
  const [caseIndex, setCaseIndex] = useState(0);
  const [showReference, setShowReference] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const item = CASES[caseIndex]!;
  const explainCase = CASES.find((c) => c.id === "physics") ?? CASES[0]!;

  const stage = (
    <View style={styles.stageArea}>
      {RENDERER === "skia" ? (
        <Player
          playable={item.playable}
          controls="full"
          ratio={16 / 9}
          fill={fullscreen}
          onFullscreenChange={setFullscreen}
          overlay={(state) => (
            <>
              {showReference ? (
                <Image source={REFERENCE[item.id]} style={[StyleSheet.absoluteFill, { opacity: 0.55 }]} resizeMode="contain" />
              ) : null}
              <SkiaHud state={state} item={item} />
            </>
          )}
        />
      ) : (
        <WebPlayer
          playable={item.playable}
          controls="full"
          ratio={16 / 9}
          fill={fullscreen}
          onFullscreenChange={setFullscreen}
          overlay={(state) => (
            <>
              {showReference ? (
                <Image source={REFERENCE[item.id]} style={[StyleSheet.absoluteFill, { opacity: 0.55 }]} resizeMode="contain" />
              ) : null}
              <WebHud state={state} item={item} />
            </>
          )}
        />
      )}
    </View>
  );

  return (
    <View style={styles.root}>
      {fullscreen ? null : (
        <View style={[styles.tabs, { paddingTop: insets.top + 6 }]}>
          {(["player", "explain"] as const).map((id) => (
            <Pressable key={id} onPress={() => setScreen(id)} style={[styles.chip, screen === id && styles.chipActive]}>
              <Text style={styles.chipText}>{id === "player" ? "播放器" : "解析页（嵌入示例）"}</Text>
            </Pressable>
          ))}
          <Text style={styles.rendererTag}>{RENDERER_TAG}</Text>
        </View>
      )}

      {screen === "explain" ? (
        <ExplanationScreen playable={explainCase.playable} />
      ) : (
        <>
          {stage}
          {fullscreen ? null : (
            <View style={[styles.controls, { paddingBottom: insets.bottom + 12 }]}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                {CASES.map((c, i) => (
                  <Pressable key={c.id} onPress={() => setCaseIndex(i)} style={[styles.chip, i === caseIndex && styles.chipActive]}>
                    <Text style={[styles.chipText, i === caseIndex && styles.chipTextActive]}>{c.title}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              <View style={styles.row}>
                <Pressable onPress={() => setShowReference((v) => !v)} style={[styles.chip, showReference && styles.chipActive]}>
                  <Text style={styles.chipText}>参考图</Text>
                </Pressable>
                <Text style={styles.note}>{item.note}</Text>
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#14161d" },
  tabs: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 },
  stageArea: { flex: 1, justifyContent: "center", backgroundColor: "#0d0f14" },
  hud: { position: "absolute", left: 8, right: 8, top: 6 },
  hudText: { color: "#9aa4b8", fontSize: 11, lineHeight: 15 },
  controls: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 18, backgroundColor: "#14161d", gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: "#232733" },
  chipActive: { backgroundColor: "#2f6fde" },
  chipText: { color: "#e8ebf2", fontSize: 13 },
  chipTextActive: { fontWeight: "700" },
  rendererTag: { marginLeft: "auto", color: "#6b7280", fontSize: 11 },
  note: { color: "#6b7280", fontSize: 11, flexShrink: 1 },
});
