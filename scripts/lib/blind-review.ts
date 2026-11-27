/** 生成 A0/A1 盲评对：评审页不标方案来源，key 单独保存。 */

export interface BlindReviewPair {
  file: string;
  runId: string;
  question: string;
  x: "a0" | "a1";
  y: "a0" | "a1";
}

function flipOf(runId: string): boolean {
  let sum = 0;
  for (const char of runId) sum = (sum + char.charCodeAt(0)) % 2;
  return sum === 0;
}

function optionLines(lines: readonly string[]): string {
  return lines.length > 0 ? lines.map((line, index) => `${index + 1}. ${line}`).join("\n") : "（空）";
}

export function buildBlindReview(input: {
  runId: string;
  question: string;
  a0: readonly string[];
  a1: readonly string[];
}): { pair: Omit<BlindReviewPair, "file">; markdown: string } {
  const x = flipOf(input.runId) ? "a0" : "a1";
  const y = x === "a0" ? "a1" : "a0";
  const byId = { a0: input.a0, a1: input.a1 };
  const markdown = [
    `# 盲评样本：${input.question}`,
    "",
    "## 方案 X",
    "",
    optionLines(byId[x]),
    "",
    "## 方案 Y",
    "",
    optionLines(byId[y]),
    "",
    "## 评分（每项 0–2，独立完成后再看 key）",
    "",
    "| 维度 | X | Y |",
    "|---|---|---|",
    "| must-explain 覆盖 | | |",
    "| 依据准确 | | |",
    "| 解释链连续 | | |",
    "| 长度 / 节奏 | | |",
    "| 教学清晰度 | | |",
    "| 总体 | | |",
    "",
    "备注：",
    "",
  ].join("\n");
  return { pair: { runId: input.runId, question: input.question, x, y }, markdown };
}
