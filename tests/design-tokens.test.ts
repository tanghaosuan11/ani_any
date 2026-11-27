import { describe, expect, it } from "vitest";
import { TOKEN_NUMBERS } from "@aniany/core";
import { THEME_TOKEN_PRESETS, tokenTheme } from "@aniany/runtime";

const theme = tokenTheme(THEME_TOKEN_PRESETS.classroom!);
const blackboard = tokenTheme(THEME_TOKEN_PRESETS.blackboard!);

describe("设计 token", () => {
  it("数值 token 都是正数", () => {
    const values = Object.values(TOKEN_NUMBERS);
    expect(values.length).toBeGreaterThan(10);
    expect(values.every((value) => Number.isFinite(value) && value > 0)).toBe(true);
  });

  it("数值 token 可从主题解析", () => {
    expect(theme.number?.("ui.spacing.md")).toBe(16);
    expect(theme.number?.("ui.radius.lg")).toBe(16);
    expect(theme.number?.("ui.stroke.hair")).toBe(1.5);
    expect(theme.number?.("symbol.minSize")).toBe(48);
    expect(theme.number?.("interaction.hit.min")).toBe(66);
  });

  it("两套主题都有图表系列色", () => {
    for (const current of [theme, blackboard]) {
      const series = [1, 2, 3, 4, 5, 6].map((index) => current.resolve(`chart.series.${index}`));
      expect(series.every((value) => value !== undefined)).toBe(true);
      expect(new Set(series).size).toBe(6);
      expect(current.resolve("chart.grid.line")).toBeDefined();
      expect(current.resolve("chart.area")).toBeDefined();
    }
  });

  it("图表与符号走命名空间别名", () => {
    expect(theme.resolve("chart.axis.line")).toBe(theme.resolve("ui.line.soft"));
    expect(theme.resolve("chart.axis.label")).toBe(theme.resolve("ui.ink.700"));
    expect(theme.resolve("symbol.fill")).toBe(theme.resolve("ui.paper.surface"));
    expect(theme.resolve("symbol.highlight")).toBe(theme.resolve("ui.accent.highlightTint"));
  });

  it("交互状态色两套主题都可解析", () => {
    const tokens = [
      "interaction.state.idle",
      "interaction.state.hover",
      "interaction.state.pressed",
      "interaction.state.correct",
      "interaction.state.wrong",
      "interaction.focus.ring",
    ];
    for (const current of [theme, blackboard]) {
      expect(tokens.filter((token) => current.resolve(token) === undefined)).toEqual([]);
    }
  });
});
