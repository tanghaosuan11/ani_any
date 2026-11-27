import { geometryRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase(
  "geometry",
  geometryRecipe(),
  {
    viewBox: { width: 420, height: 300 },
    points: [
      { id: "A", x: 60, y: 40, label: "A" },
      { id: "B", x: 360, y: 40, label: "B" },
      { id: "C", x: 60, y: 240, label: "C" },
    ],
    segments: [
      { from: "A", to: "B", label: "3" },
      { from: "C", to: "A", label: "4" },
      { from: "C", to: "B", label: "5" },
    ],
    circles: [{ center: "A", radius: 46 }],
    labels: [{ text: "∠C = 90°", x: 250, y: 100 }],
  },
  { narration: "几何图基线" }
);
