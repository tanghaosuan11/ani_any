import { plotRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "plot-trig",
  plotRecipe(),
  {
    kind: "cartesian",
    id: "plot-1",
    stepRef: "step-1",
    variable: "x",
    label: "y = sin x",
    xMin: -Math.PI,
    xMax: Math.PI,
    curves: [{ kind: "trig", fn: "sin" }],
  },
  { narration: "函数图像" }
);
