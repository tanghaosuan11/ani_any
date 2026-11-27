import { plotRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "plot-cartesian",
  plotRecipe(),
  {
    kind: "cartesian",
    id: "plot-1",
    stepRef: "step-1",
    variable: "x",
    label: "y = x² - 2x - 3",
    xMin: -2,
    xMax: 4,
    curves: [{ kind: "polynomial", coefficients: [-3, -2, 1] }],
  },
  { narration: "函数图像" }
);
