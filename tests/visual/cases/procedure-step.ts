import { procedureStepRecipe, type ProcedureStepProps } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const props: ProcedureStepProps = {
  title: "打出一张同色或同数字/符号的牌",
  detail: "万能牌（变色、+4）随时可出并指定颜色；没有可出的牌就摸一张，摸到能出立即打。",
  kind: "step",
  mode: "procedure",
  index: 2,
  total: 6,
};

export default recipeCase("procedure-step", procedureStepRecipe(), props as unknown as Record<string, unknown>, {
  layout: { contentFit: "fill" },
  viewport: { width: 1280, height: 900 },
  narration: "当前步骤卡基线",
});
