import { plotRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const circle = Array.from({ length: 73 }, (_, i) => {
  const t = (i / 72) * Math.PI * 2;
  return { x: Math.cos(t), y: Math.sin(t) };
});

export default recipeCase(
  "plot-circle",
  plotRecipe(),
  {
    kind: "cartesian",
    id: "plot-1",
    stepRef: "step-1",
    label: "x² + y² = 1",
    xMin: -2,
    xMax: 2,
    yMin: -2,
    yMax: 2,
    aspect: "equal",
    curves: [{ kind: "points", points: circle }],
  },
  { narration: "圆的坐标图" }
);
