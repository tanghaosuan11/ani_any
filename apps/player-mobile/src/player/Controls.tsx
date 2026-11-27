import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export interface ControlsProps {
  playing: boolean;
  time: number;
  duration: number;
  fullscreen?: boolean;
  onToggle(): void;
  onSeekRatio(ratio: number): void;
  onToggleFullscreen?(): void;
}

const clock = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

function FullscreenButton({
  fullscreen,
  onPress,
  floating = false,
}: {
  fullscreen: boolean;
  onPress(): void;
  floating?: boolean;
}): React.JSX.Element {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={fullscreen ? "退出全屏" : "全屏"}
      onPress={onPress}
      style={[styles.fullscreen, floating ? styles.floating : styles.inline]}
    >
      <Text style={styles.fullscreenText}>{fullscreen ? "退出" : "全屏"}</Text>
    </Pressable>
  );
}

/** 覆盖层：没在播时整块可点（首帧 + 播放按钮），在播时只留暂停角标、进度线和全屏入口。 */
export function PlayerOverlay({
  playing,
  time,
  duration,
  fullscreen = false,
  onToggle,
  onToggleFullscreen,
}: ControlsProps): React.JSX.Element {
  const progress = duration > 0 ? Math.min(1, time / duration) : 0;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {playing ? (
        <Pressable accessibilityRole="button" accessibilityLabel="暂停" onPress={onToggle} style={styles.pauseBadge}>
          <Text style={styles.pauseIcon}>❚❚</Text>
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="播放" onPress={onToggle} style={[StyleSheet.absoluteFill, styles.center]}>
          <View style={styles.playBadge}>
            <Text style={styles.playIcon}>▶</Text>
          </View>
        </Pressable>
      )}
      {onToggleFullscreen ? <FullscreenButton fullscreen={fullscreen} onPress={onToggleFullscreen} floating /> : null}
      <View pointerEvents="none" style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
      </View>
    </View>
  );
}

/** 完整控制条：播放 / 拖动 / 时钟 / 全屏。 */
export function PlayerBar({
  playing,
  time,
  duration,
  fullscreen = false,
  onToggle,
  onSeekRatio,
  onToggleFullscreen,
}: ControlsProps): React.JSX.Element {
  const [width, setWidth] = useState(1);
  const progress = duration > 0 ? Math.min(1, time / duration) : 0;
  return (
    <View style={styles.bar}>
      <Pressable accessibilityRole="button" accessibilityLabel={playing ? "暂停" : "播放"} onPress={onToggle} style={styles.barButton}>
        <Text style={styles.barButtonText}>{playing ? "❚❚" : "▶"}</Text>
      </Pressable>
      <Pressable
        style={styles.scrub}
        onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
        onPress={(e) => onSeekRatio(e.nativeEvent.locationX / width)}
      >
        <View style={styles.scrubTrack} />
        <View style={[styles.scrubFill, { width: `${progress * 100}%` }]} />
      </Pressable>
      <Text style={styles.clock}>
        {clock(time)} / {clock(duration)}
      </Text>
      {onToggleFullscreen ? <FullscreenButton fullscreen={fullscreen} onPress={onToggleFullscreen} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  playBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20,22,29,0.72)",
  },
  playIcon: { color: "#f2f4f8", fontSize: 20, marginLeft: 3 },
  pauseBadge: {
    position: "absolute",
    right: 10,
    bottom: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20,22,29,0.55)",
  },
  pauseIcon: { color: "#f2f4f8", fontSize: 12 },
  fullscreen: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: "rgba(20,22,29,0.55)" },
  floating: { position: "absolute", right: 10, top: 10 },
  inline: {},
  fullscreenText: { color: "#e8ebf2", fontSize: 12 },
  progressTrack: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: "rgba(20,22,29,0.18)" },
  progressFill: { height: 3, backgroundColor: "#2f6fde" },
  bar: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  barButton: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: "#232733" },
  barButtonText: { color: "#e8ebf2", fontSize: 12 },
  scrub: { flex: 1, height: 22, justifyContent: "center" },
  scrubTrack: { height: 4, borderRadius: 2, backgroundColor: "#2a2f3d" },
  scrubFill: { position: "absolute", height: 4, borderRadius: 2, backgroundColor: "#8ec5ff" },
  clock: { color: "#9aa4b8", fontSize: 12, fontVariant: ["tabular-nums"] },
});
