import { formulasPlayable } from "./formulas";
import { HISTORY_CASES } from "./history";
import { lessonPlayable } from "./lesson";
import { probePlayable } from "./probe";

export interface MobileCase {
  id: string;
  title: string;
  note: string;
  playable: string;
}

/** 切片用例：风险探针 / 公式覆盖 / 样板板书 + `pnpm mobile:history` 生成的历史课件。 */
export const CASES: MobileCase[] = [
  {
    id: "probe",
    title: "探针",
    note: "公式 path / 中英混排 / draw 裁剪 / 组不透明度",
    playable: probePlayable,
  },
  {
    id: "formulas",
    title: "公式覆盖",
    note: "22 种写法；右侧标注哪些走 path、哪些退回 SVG",
    playable: formulasPlayable,
  },
  {
    id: "lesson",
    title: "样板板书",
    note: "切片自带的最小推导（1920×1080）",
    playable: lessonPlayable,
  },
  ...HISTORY_CASES,
];
