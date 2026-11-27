import { describe, expect, it } from "vitest";
import { paragraphRecipe } from "@aniany/components";
import { compileDocument } from "@aniany/engine";
import type { SceneDocument } from "@aniany/contracts";

const text = "先看这个方程，它在两边都有未知数。移项，把未知数集中到一边。最后得到结果。";
const sentences = ["先看这个方程，它在两边都有未知数", "移项，把未知数集中到一边", "最后得到结果"];

const document: SceneDocument = {
  schemaVersion: "2.0",
  id: "doc-text-sentences",
  language: "zh",
  theme: { id: "classroom" },
  assets: [],
  scenes: [
    {
      id: "s1",
      layout: { template: "center" },
      nodes: [{ id: "n-b1", beatId: "b1", componentType: "text", props: { text, sentences } }],
      beats: [
        {
          id: "b1",
          narration: { text, sentences },
          partChanges: sentences.map((_, index) => ({ part: `n-b1#sent-${index}`, action: "show" as const, sentence: index })),
        },
      ],
    },
  ],
};

const settings = {
  themePreset: "classroom" as const,
  measurerProfile: "naive-text/1",
  layoutEngine: { id: "stack", version: "1" },
  components: {
    schemaVersion: "component-snapshot/1",
    id: "cs",
    targetProfile: "web",
    components: [paragraphRecipe()],
    contentHash: "h",
  },
  limits: { canvasWidth: 560, canvasHeight: 360 },
  viewport: { width: 800, height: 600 },
};

describe("纯文本按句出现", () => {
  it("分句各自成为独立 show 条目", () => {
    const compiled = compileDocument(document, settings as never);
    expect(compiled.issues.filter((issue) => issue.severity === "error")).toEqual([]);
    const playable = JSON.parse(compiled.playable) as {
      timeline: Array<{ kind: string; nodeId?: string; at: number; text?: string }>;
    };
    const shows = playable.timeline.filter((entry) => entry.kind === "show" && entry.nodeId?.includes("#sent-"));
    expect(shows.map((entry) => entry.nodeId)).toEqual(["s1:n-b1#sent-0", "s1:n-b1#sent-1", "s1:n-b1#sent-2"]);
  });

  it("每句不早于对应旁白出现", () => {
    const compiled = compileDocument(document, settings as never);
    const playable = JSON.parse(compiled.playable) as {
      timeline: Array<{ kind: string; nodeId?: string; at: number; text?: string }>;
    };
    const narration = playable.timeline.filter((entry) => entry.kind === "narration");
    const shows = playable.timeline.filter((entry) => entry.kind === "show" && entry.nodeId?.includes("#sent-"));
    expect(narration).toHaveLength(sentences.length);
    shows.forEach((show, index) => {
      expect(show.at).toBeGreaterThanOrEqual(narration[index]!.at);
    });
  });
});
