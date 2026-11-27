import { plotRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const points = Array.from({ length: 61 }, (_, i) => {
  const y = -1.5 + (3 * i) / 60;
  return { x: y * y, y };
});

export default recipeCase(
  "plot-parabola-y",
  plotRecipe(),
  {
    kind: "cartesian",
    id: "plot-1",
    stepRef: "step-1",
    label: "x = y²",
    yMin: -2,
    yMax: 2,
    aspect: "equal",
    aspectAxis: "y",
    curves: [{ kind: "points", points }],
  },
  { narration: "竖着的抛物线" }
);
