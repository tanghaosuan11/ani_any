/**
 * 设计规则体检：编译产物上可计算的那几条规则，输出违规清单与分布。
 *
 *   pnpm design-check              # 内置 demo 课件
 *   pnpm design-check <runId>...   # 指定冻结运行（tests/fixtures/runs）
 *
 * 只报告、不失败：阈值在 packages/core/src/design-rules.ts，调完重跑看数字。
 */
import { join } from "node:path";
import { HIT_AREA_MIN, LINE_CHARS_MAX, STROKE_WIDTH_MIN, TEXT_LINES_MAX } from "@aniany/core";
import { demoPlayables } from "../apps/player-web/src/demo-playable";
import { auditPlayable } from "./lib/design-audit";
import { computeRunPlayable } from "./lib/live-run";

const RULE_TEXT: Record<string, string> = {
  R1: `行长 ≤ ${LINE_CHARS_MAX} 字`,
  R6: "同屏强调色 ≤ 1 种",
  R7: `描边 ≥ ${STROKE_WIDTH_MIN}px`,
  R8: `命中区 ≥ ${HIT_AREA_MIN}px`,
  R9: `单块 ≤ ${TEXT_LINES_MAX} 行`,
};

interface Entry {
  lesson: string;
  playable: string;
}

async function collect(runIds: string[]): Promise<Entry[]> {
  if (runIds.length === 0) return demoPlayables.map((item) => ({ lesson: item.id, playable: item.playable }));
  const out: Entry[] = [];
  for (const runId of runIds) {
    const live = await computeRunPlayable(runId, join(process.cwd(), "tests", "fixtures", "runs"));
    out.push({ lesson: runId, playable: live.playable });
  }
  return out;
}

const pad = (value: string | number, width: number) => String(value).padEnd(width);

function main(raw: Entry[]): void {
  const audits = raw.map((item) => auditPlayable(item.lesson, item.playable));

  console.log(`\n设计规则体检（${audits.length} 节课）\n`);
  console.log(`${pad("课件", 22)}${pad("文本", 6)}${pad("最长行", 8)}${pad("最多行", 8)}${pad("违规", 6)}`);
  for (const audit of audits) {
    const { stats, violations } = audit;
    console.log(
      `${pad(audit.lesson, 22)}${pad(stats.textNodes, 6)}${pad(stats.maxLineChars, 8)}${pad(stats.maxBlockLines, 8)}${pad(violations.length, 6)}`
    );
  }

  const all = audits.flatMap((audit) => audit.violations);
  console.log("");
  for (const rule of Object.keys(RULE_TEXT)) {
    const hits = all.filter((violation) => violation.rule === rule);
    if (hits.length === 0) {
      console.log(`  ${rule} ${RULE_TEXT[rule]}：0 处`);
      continue;
    }
    const byLesson = new Map<string, number>();
    for (const hit of hits) byLesson.set(hit.lesson, (byLesson.get(hit.lesson) ?? 0) + 1);
    const spread = [...byLesson].map(([lesson, n]) => `${lesson} ${n}`).join("、");
    console.log(`  ${rule} ${RULE_TEXT[rule]}：${hits.length} 处（${spread}）`);
  }

  const longest = audits
    .flatMap((audit) => audit.violations.filter((violation) => violation.rule === "R1"))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  if (longest.length > 0) {
    console.log("\n  最长的几行：");
    for (const violation of longest) console.log(`    ${violation.lesson} ${violation.value} 字（上限 ${violation.limit}）${violation.nodeId ?? ""}`);
  }

  console.log("\n  调阈值：packages/core/src/design-rules.ts；看像素：pnpm visual。\n");
}

main(await collect(process.argv.slice(2)));
