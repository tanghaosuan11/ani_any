import { comparisonRecipe, type ComparisonProps } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const props: ComparisonProps = {
  mode: "matrix",
  dimensions: ["能量密度", "循环寿命", "成本", "安全性"],
  columns: [
    { id: "li", title: "锂电池", points: ["优势：能量密度高、循环寿命较长", "短板：成本较高，需要热管理"] },
    { id: "lead", title: "铅酸电池", points: ["优势：成本低、技术成熟", "短板：能量密度低、笨重"] },
    { id: "sodium", title: "钠离子电池", points: ["优势：资源丰富、成本潜力大", "短板：能量密度通常低于锂电"] },
  ],
  footer: "按应用场景权衡：重比能量选锂电，重低成本选铅酸，大规模储能可选钠电。",
};

export default recipeCase("compare", comparisonRecipe(), props as unknown as Record<string, unknown>, {
  layout: { contentFit: "fill" },
  viewport: { width: 1280, height: 900 },
  narration: "对比栏基线",
});
