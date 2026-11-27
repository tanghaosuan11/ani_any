import { describe, expect, it } from "vitest";
import { figureSpotlightForBeats } from "../src/composition-figure";

const plan = {
  entities: [
    { id: "b1", label: "电池" },
    { id: "r1", label: "电阻" },
    { id: "l1", label: "灯泡" },
  ],
  annotations: [{ id: "a1", target: { entity: "b1" }, text: "电源提供电压" }],
} as never;

const beats = [
  { id: "b1", stepRef: "s1", narration: { text: "电池提供电压" } },
  { id: "b2", stepRef: "s2", narration: { text: "电流经过电阻" } },
  { id: "b3", stepRef: "s3", narration: { text: "最后得到结论" } },
  { id: "b4", stepRef: "s4", narration: { text: "电池、电阻、灯泡串联" } },
] as never;

const contentModel = {
  steps: [
    { id: "s1", description: "电池是电源" },
    { id: "s2", description: "电阻限制电流" },
    { id: "s3", description: "总结" },
    { id: "s4", description: "整体回路" },
  ],
} as never;

describe("图元 spotlight", () => {
  it("旁白点名的元件与其标注进入 spotlight", () => {
    const map = figureSpotlightForBeats(plan, beats, contentModel, "figure-s1");
    expect(map.get("b1")).toEqual(["figure-s1#b1", "figure-s1#label-b1", "figure-s1#b1-label", "figure-s1#a1"]);
  });

  it("未点名元件不生成 spotlight", () => {
    const map = figureSpotlightForBeats(plan, beats, contentModel, "figure-s1");
    expect(map.has("b3")).toBe(false);
  });

  it("角色词命中时突出力学图元", () => {
    const mechanical = {
      entities: [{ id: "gravity", role: "gravity", label: "G" }],
      annotations: [{ id: "gravity-label", target: { entity: "gravity" }, text: "G" }],
    } as never;
    const mechanicalBeats = [{ id: "b1", stepRef: "s1", narration: { text: "重力方向竖直向下" } }] as never;
    const map = figureSpotlightForBeats(mechanical, mechanicalBeats, contentModel, "figure-s1", { gravity: ["重力"] });
    expect(map.get("b1")).toEqual(
      expect.arrayContaining(["figure-s1#gravity", "figure-s1#gravity-label", "figure-s1#label-gravity"])
    );
  });

  it("同一拍点名两个元件都突出", () => {
    const map = figureSpotlightForBeats(plan, beats, contentModel, "figure-s1");
    expect(map.get("b4")).toEqual([
      "figure-s1#b1",
      "figure-s1#label-b1",
      "figure-s1#b1-label",
      "figure-s1#a1",
      "figure-s1#r1",
      "figure-s1#label-r1",
      "figure-s1#r1-label",
      "figure-s1#l1",
      "figure-s1#label-l1",
      "figure-s1#l1-label",
    ]);
  });
});
