import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_GRAMMARS } from "@aniany/authoring";

const catalog = readFileSync(new URL("../docs/plans/animation-catalog.md", import.meta.url), "utf8");
const rowOf = (id: string): string | undefined =>
  catalog.split("\n").find((line) => line.startsWith(`| \`${id}\` |`));

describe("动画目录覆盖", () => {
  it("每个 Grammar 都有目录行", () => {
    expect(DEFAULT_VISUAL_GRAMMARS.map((grammar) => grammar.id).filter((id) => !rowOf(id))).toEqual([]);
  });

  it("目录行字段完整", () => {
    for (const grammar of DEFAULT_VISUAL_GRAMMARS) {
      const cells = rowOf(grammar.id)?.split("|").slice(1, -1).map((cell) => cell.trim()) ?? [];
      expect(cells.length, grammar.id).toBe(6);
      expect(cells.every(Boolean), grammar.id).toBe(true);
    }
  });
});
