import type { LayoutPolicy } from "@aniany/contracts";

/**
 * 通用布局策略（纯数据）：domain pack 可 spread 后只覆写 id/default。
 *
 * - 公式推导：center（term morph 依赖原地演变）
 * - 流程/步骤：flow（累积，避免一句一屏）
 * - 对比：grid
 */
export const defaultLayoutPolicy: LayoutPolicy = {
  id: "layout.default",
  version: "1",
  default: { template: "center", widthBudget: "viewport" },
  rules: [
    // 幕内有以原题为画面主体的讲解（逐项分析）：题板版式，原题铺满常驻，讲解靠标注与旁白。
    { when: { hasMaterial: true }, layout: { template: "board", widthBudget: "viewport" } },
    // 讲知识点：同一版式，关系图在常驻区，概念在下方逐条替换。
    { when: { hasReference: true }, layout: { template: "board", widthBudget: "viewport" } },
    // 计算类公式推导：板书模板（标题带 + 逐行堆叠、按等号对齐，保留推导过程）。
    { when: { hasFormula: true, contentKind: "computed" }, layout: { template: "derivation", widthBudget: "viewport" }, titleBand: true },
    // 其它带公式的幕（讲解中偶有公式）：讲解模板原地演变，避免文字段落被当成推导行堆叠。
    { when: { hasFormula: true }, layout: { template: "lecture", widthBudget: "viewport", contentFit: "fill" }, titleBand: true },
    // 步骤类：在视口宽内换行、竖向累积，相机只纵向滚动（宽画布会让相机左右折返）。
    { when: { contentKind: "procedural" }, layout: { template: "flow", widthBudget: "viewport", arrange: "column" } },
    { when: { contentKind: "comparative" }, layout: { template: "grid", widthBudget: "wide" } },
  ],
};
