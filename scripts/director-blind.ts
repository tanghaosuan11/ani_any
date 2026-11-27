/** 生成 A0/A1 盲评页；key.json 不能给评审。 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrozenBaseline } from "./lib/director-baseline";
import { buildBlindReview, type BlindReviewPair } from "./lib/blind-review";
import { readFrozenRun, readJson } from "./lib/frozen-run";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const baseline = arg("--baseline") ?? "ai-runs/director-baseline";
const a1Dir = arg("--a1") ?? "ai-runs/a1";
const out = arg("--out") ?? "ai-runs/blind-review";
const manifest = readJson<FrozenBaseline>(join(baseline, "manifest.json"));
if (!manifest) {
  console.error(`${baseline} 缺少 manifest.json`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
const pairs: BlindReviewPair[] = [];
let index = 0;
for (const frozen of manifest.runs) {
  const run = readFrozenRun(baseline, frozen.runId);
  if (!run.contentModel) continue;
  const a1Meta = readJson<{ projectable?: boolean; projected?: boolean }>(join(a1Dir, frozen.runId, "meta.json"));
  if (a1Meta?.projectable !== true && a1Meta?.projected !== true) continue;
  const a0 = (run.contentModel.steps ?? [])
    .filter((step) => step.kind === "reason")
    .map((step) => `${step.description ?? ""}${step.claimRefs?.length ? ` [${step.claimRefs.join(", ")}]` : ""}`);
  const units = readJson<{ units?: Array<{ text: string; claimRefs?: string[]; relationRefs?: string[] }> }>(
    join(a1Dir, frozen.runId, "units.json")
  )?.units;
  if (!a0.length || !units?.length) continue;
  const a1 = units.map((unit) => {
    const refs = [...(unit.claimRefs ?? []), ...(unit.relationRefs ?? [])];
    return `${unit.text}${refs.length > 0 ? ` [${refs.join(", ")}]` : ""}`;
  });
  const { pair, markdown } = buildBlindReview({
    runId: frozen.runId,
    question: run.meta?.question ?? frozen.question,
    a0,
    a1,
  });
  index++;
  const file = `review-${index}.md`;
  writeFileSync(join(out, file), markdown, "utf-8");
  pairs.push({ file, ...pair });
}
writeFileSync(join(out, "key.json"), `${JSON.stringify({ schemaVersion: "blind-review/1", pairs }, null, 2)}\n`, "utf-8");
console.log(`wrote ${pairs.length} 对盲评 → ${out}（review-*.md 给评审；key.json 不要给评审）`);
