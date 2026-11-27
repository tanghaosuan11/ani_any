import { describe, expect, it } from "vitest";
import type { DiagramSpec } from "@aniany/contracts";
import { circuitDiagramRecipe } from "../src/index";

function spec(labelAt: { x: number; y: number }): DiagramSpec {
  return {
    canvas: { width: 400, height: 200 },
    symbols: [{ id: "r1", ref: "resistor", at: { x: 240, y: 100 } }],
    connectors: [],
    labels: [{ id: "l1", at: labelAt, text: "R" }],
  };
}

describe("diagram 标注与符号重叠校验", () => {
  it("标注压住符号 → 警告（不阻断编译）", () => {
    const issues = circuitDiagramRecipe().validate!(spec({ x: 220, y: 70 }));
    const overlap = issues.filter((i) => i.code === "DIAGRAM_LABEL_OVERLAP");
    expect(overlap).toHaveLength(1);
    expect(overlap[0]!.severity).toBe("warning");
  });

  it("标注在符号外 → 无警告", () => {
    const issues = circuitDiagramRecipe().validate!(spec({ x: 235, y: 120 }));
    expect(issues.some((i) => i.code === "DIAGRAM_LABEL_OVERLAP")).toBe(false);
  });
});
