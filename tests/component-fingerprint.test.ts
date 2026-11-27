import { describe, expect, it } from "vitest";
import { textRecipe } from "@aniany/contracts/testing";
import { withComponentFingerprint } from "@aniany/components/fingerprint";

function snapshot(version = "1", withMeasure = false) {
  const recipe = textRecipe("text");
  return withComponentFingerprint({
    schemaVersion: "component-snapshot/1",
    id: "cs",
    targetProfile: "web",
    components: [
      {
        ...recipe,
        version,
        ...(withMeasure ? { measure: () => ({ width: 10, height: 10 }) } : {}),
      },
    ],
  });
}

describe("组件快照指纹", () => {
  it("相同清单指纹稳定", () => {
    expect(snapshot().contentHash).toBe(snapshot().contentHash);
    expect(snapshot().contentHash).toHaveLength(64);
  });

  it("组件版本变化会改变指纹", () => {
    expect(snapshot("1").contentHash).not.toBe(snapshot("2").contentHash);
  });

  it("实现能力变化会改变指纹", () => {
    expect(snapshot("1").contentHash).not.toBe(snapshot("1", true).contentHash);
  });
});
