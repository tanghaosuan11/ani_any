/** 生成 must-explain 评审表：列出冻结 baseline 的 claims 与候选，最终仍由人工确认。 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrozenBaseline } from "./lib/director-baseline";
import { readFrozenRun, readJson } from "./lib/frozen-run";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const baseline = arg("--baseline") ?? "ai-runs/director-baseline";
const out = arg("--out") ?? "ai-runs/must-explain.review.md";
const manifest = readJson<FrozenBaseline>(join(baseline, "manifest.json"));
if (!manifest) {
  console.error(`${baseline} 缺少 manifest.json`);
  process.exit(1);
}

const lines: string[] = [
  "# Must-explain 评审表",
  "",
  "自动生成，不是预注册结果。候选来自 Knowledge 的 `conclusion.explanationClaimRefs`；",
  "人工确认后写入 `must-explain.json`，再用 `director:freeze --must-explain ... --require-must-explain` 冻结。",
  "",
];
let candidates = 0;
for (const frozen of manifest.runs) {
  const run = readFrozenRun(baseline, frozen.runId);
  lines.push(`## ${frozen.runId} · ${run.meta?.question ?? frozen.question}`, "");
  lines.push(`- domain: ${run.meta?.domain ?? "?"}`);
  lines.push(`- versions: ${Object.entries(frozen.versions).map(([key, value]) => `${key}=${value ?? "?"}`).join(", ")}`);
  lines.push("");
  if (!run.knowledge) {
    lines.push("- 缺少 Knowledge，无法评审", "");
    continue;
  }
  const refs = [...new Set((run.knowledge.conclusion?.explanationClaimRefs ?? []).flat())];
  candidates += refs.length;
  lines.push("### Claims", "", "| id | verification | text |", "|---|---|---|");
  for (const claim of run.knowledge.claims) {
    lines.push(`| ${claim.id} | ${claim.verification} | ${claim.text.replace(/\|/g, "\\|")} |`);
  }
  lines.push("", "### 候选 must-explain", "");
  if (refs.length > 0) {
    for (const id of refs) lines.push(`- [ ] ${id}`);
  } else {
    lines.push("- 无结论依据候选；需人工从 claims 选择，或标注不适用");
  }
  const explanation = run.knowledge.conclusion?.explanation ?? [];
  if (explanation.length > 0) {
    lines.push("", "### 现有 explanation", "");
    explanation.forEach((text, index) => {
      const claimRefs = run.knowledge!.conclusion?.explanationClaimRefs?.[index] ?? [];
      lines.push(`${index + 1}. ${text}${claimRefs.length > 0 ? `（${claimRefs.join(", ")}）` : ""}`);
    });
  }
  lines.push("");
}

writeFileSync(out, `${lines.join("\n")}\n`, "utf-8");
console.log(`wrote ${out}（${manifest.runs.length} 条，候选 ${candidates} 个；需人工确认）`);
