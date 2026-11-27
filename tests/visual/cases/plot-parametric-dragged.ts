import { plotRecipe } from "@aniany/components";
import { defineVisualCase } from "../../../scripts/lib/visual-case";

function plotProps(a: number) {
  return {
    kind: "cartesian",
    id: "plot-1",
    stepRef: "step-1",
    label: "y = a x²",
    xMin: -3,
    xMax: 3,
    yMin: 0,
    yMax: 6,
    curves: [{ kind: "polynomial", coefficients: [0, 0, a] }],
  };
}

export default defineVisualCase({
  name: "plot-parametric-dragged",
  nodes: [{ id: "n-1", componentType: "plot", props: plotProps(1) }],
  recipes: [plotRecipe()],
  interactions: [
    {
      id: "s1",
      kind: "slider",
      parameter: "a",
      min: 0.5,
      max: 2,
      step: 0.5,
      value: 1,
      nodeId: "n-1",
      frames: [0.5, 1, 1.5, 2].map((value) => ({ value, props: plotProps(value) })),
    },
  ],
  actions: [{ kind: "parameter", name: "a", value: 2 }],
  narration: "参数化函数图像（拖动到 2）",
});
