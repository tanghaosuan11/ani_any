import { timelineRecipe, type TimelineProps } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

const props: TimelineProps = {
  events: [
    { id: "sui", marker: "605", title: "隋代：创立", detail: "隋文帝废九品中正，隋炀帝设进士科，科举制正式形成。" },
    { id: "tang", marker: "唐", title: "唐代：完善", detail: "常科以进士、明经为主，武则天增设殿试与武举。" },
    { id: "song", marker: "宋", title: "宋代：改革", detail: "确立解试—省试—殿试三级考试，推行糊名、誊录。" },
    { id: "ming-qing", marker: "明清", title: "明清：定型", detail: "八股文成为固定文体，乡试、会试、殿试层层递进。" },
    { id: "qing-end", marker: "1905", title: "清末：废止", detail: "清廷废除科举，科举制退出历史舞台。" },
  ],
};

export default recipeCase("timeline", timelineRecipe(), props as unknown as Record<string, unknown>, {
  layout: { contentFit: "fill" },
  viewport: { width: 1280, height: 900 },
  narration: "时间轴基线",
});
