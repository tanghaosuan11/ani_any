import { describe, expect, it } from "vitest";
import type { ComponentRecipe } from "@aniany/contracts";
import type { VisualCase } from "../scripts/lib/visual-case";
import { coverageReport } from "../scripts/lib/visual-coverage";

const recipe = (...capabilities: string[]) => ({ implements: capabilities }) as unknown as ComponentRecipe;

const source = {
  name: "general",
  components: [recipe("visual.text"), recipe("visual.steps"), recipe("visual.annotation")],
};

/** 只关心能力，其余字段用不到。 */
const visualCase = (capabilities: string[]): VisualCase =>
  ({
    name: "case",
    document: {},
    components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: capabilities.map((c) => recipe(c)) },
  }) as unknown as VisualCase;

const report = (cases: VisualCase[]) => coverageReport([source], cases);

describe("基线覆盖率", () => {
  it("recipe 声明的能力算已覆盖", () => {
    expect(report([visualCase(["visual.text"])]).covered).toEqual(["visual.text"]);
  });

  it("缺的能力进 missing", () => {
    expect(report([]).missing.map((item) => item.capability)).toEqual(["visual.text", "visual.steps"]);
  });

  it("missing 带上来源 profile", () => {
    expect(report([]).missing[0]!.from).toBe("general");
  });

  it("不适用项单列", () => {
    expect(report([]).excluded.map((item) => item.capability)).toEqual(["visual.annotation"]);
  });

  it("显式 capability 也算覆盖", () => {
    const explicit = { ...visualCase([]), capability: "visual.steps" } as VisualCase;
    expect(report([explicit]).covered).toEqual(["visual.steps"]);
  });
});
