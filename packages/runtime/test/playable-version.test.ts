import { describe, expect, it } from "vitest";
import { decodePlayable } from "../src/playable";

const v3 = {
  schemaVersion: "playable/3",
  documentId: "d",
  theme: { id: "classroom" },
  scene: { root: { kind: "group", children: [] } },
  timeline: [],
  duration: 0,
};

describe("playable 版本边界", () => {
  it("playable/3 可以解码", () => {
    expect(decodePlayable(JSON.stringify(v3)).schemaVersion).toBe("playable/3");
  });

  it("未知版本仍然报错", () => {
    expect(() => decodePlayable(JSON.stringify({ schemaVersion: "playable/9" }))).toThrow();
  });

  it("playable/2 保持原行为", () => {
    expect(() => decodePlayable(JSON.stringify({ schemaVersion: "playable/2" }))).toThrow();
  });
});
