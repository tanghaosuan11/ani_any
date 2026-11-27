import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Player } from "../player";
import { RENDERER } from "../renderer";
import { WebPlayer } from "../webview";

/** 题目解析页示例：播放器嵌在滚动内容里，宿主只给定比容器。 */
export function ExplanationScreen({ playable }: { playable: string }): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
      <Text style={styles.tag}>题目解析</Text>
      <Text style={styles.question}>画出斜面上物块的受力示意图，并画出电池、电阻、灯泡串联的电路图。</Text>

      <View style={styles.options}>
        {["A. 只画重力", "B. 重力、支持力、摩擦力", "C. 重力与拉力", "D. 只画支持力"].map((item, i) => (
          <Text key={item} style={[styles.option, i === 1 && styles.optionPicked]}>
            {item}
          </Text>
        ))}
      </View>

      <Text style={styles.section}>解析</Text>
      <View style={styles.playerBox}>
        {RENDERER === "skia" ? (
          <Player playable={playable} controls="overlay" ratio={16 / 9} allowFullscreen={false} />
        ) : (
          <WebPlayer playable={playable} controls="overlay" ratio={16 / 9} allowFullscreen={false} />
        )}
      </View>

      <Text style={styles.body}>
        物块在斜面上受三个力：竖直向下的重力、垂直斜面向上的支持力、沿斜面方向的摩擦力。
        电路部分从电源正极出发，依次经过电阻和灯泡回到负极，是串联回路。
      </Text>
      <Text style={styles.hint}>点画面里的图形可以展开标注；宿主也可以用 ref 控制播放（见 README）。</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#14161d" },
  content: { padding: 16, gap: 12 },
  tag: { color: "#8ec5ff", fontSize: 12, letterSpacing: 1 },
  question: { color: "#e8ebf2", fontSize: 17, lineHeight: 26 },
  options: { gap: 6 },
  option: { color: "#9aa4b8", fontSize: 14, lineHeight: 22 },
  optionPicked: { color: "#7ad19a" },
  section: { color: "#e8ebf2", fontSize: 15, fontWeight: "700", marginTop: 4 },
  playerBox: { width: "100%", borderRadius: 12, overflow: "hidden", backgroundColor: "#0d0f14" },
  body: { color: "#c8cfdd", fontSize: 14, lineHeight: 22 },
  hint: { color: "#6b7280", fontSize: 12, lineHeight: 18 },
});
