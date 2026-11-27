import { describe, expect, it } from "vitest";
import { TOKEN_ALIASES, TOKEN_NAMESPACED_ALIASES, withTokenAliases } from "@aniany/core";
import { THEME_TOKEN_PRESETS } from "../src/theme";

const presets = Object.entries(THEME_TOKEN_PRESETS);

describe("主题别名", () => {
  for (const [id, tokens] of presets) {
    it(`${id} 的旧名全部有值`, () => {
      expect(Object.keys(TOKEN_ALIASES).filter((legacy) => tokens[legacy] === undefined)).toEqual([]);
    });

    it(`${id} 的新名全部有值`, () => {
      expect(Object.values(TOKEN_ALIASES).filter((namespaced) => tokens[namespaced] === undefined)).toEqual([]);
    });

    it(`${id} 别名与旧名同值`, () => {
      const mismatched = Object.entries(TOKEN_ALIASES).filter(([legacy, namespaced]) => tokens[legacy] !== tokens[namespaced]);
      expect(mismatched).toEqual([]);
    });
  }

  for (const [id, tokens] of presets) {
    it(`${id} 的交互状态与来源同值`, () => {
      const mismatched = Object.entries(TOKEN_NAMESPACED_ALIASES).filter(([alias, source]) => tokens[alias] !== tokens[source]);
      expect(mismatched).toEqual([]);
    });
  }

  it("交互别名可覆盖", () => {
    const tokens = withTokenAliases({ "ui.status.success": "#111", "interaction.state.correct": "#222" });
    expect(tokens["interaction.state.correct"]).toBe("#222");
  });

  it("已显式声明的新名不被覆盖", () => {
    expect(withTokenAliases({ "text.primary": "#111", "ui.ink.900": "#222" })["ui.ink.900"]).toBe("#222");
  });

  it("旧名缺失时不补新名", () => {
    expect(withTokenAliases({ "text.primary": "#111" })["ui.accent.base"]).toBeUndefined();
  });
});
