/** 由 `pnpm mobile:history` 生成，勿手改。 */
import { historyPlotPlayable } from "./history-plot";
import { historyTimelinePlayable } from "./history-timeline";
import { historyPhysicsPlayable } from "./history-physics";
import { historyAlgebraPlayable } from "./history-algebra";

export const HISTORY_CASES = [
  { id: "plot", title: "函数图像", note: "正弦曲线 / 坐标轴 / 端点", playable: historyPlotPlayable },
  { id: "timeline", title: "时间轴", note: "结构化版式 / 时间轴卡片", playable: historyTimelinePlayable },
  { id: "physics", title: "物理综合", note: "受力图 + 电路图", playable: historyPhysicsPlayable },
  { id: "algebra", title: "推导板书", note: "解方程 / 逐项推导", playable: historyAlgebraPlayable },
];
