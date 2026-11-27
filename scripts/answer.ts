/**
 * 命令行：走 answer workflow，只做输入归一化 + 理解 + 文本回答，不编译动画。
 * 用法：
 *   pnpm answer "什么是 Rust 的所有权？"
 *   pnpm answer --document article.md
 */
import { basename } from "node:path";
import { readFileSync } from "node:fs";
import { generateAnswer, type AnswerDocumentInput } from "./lib/answer-run";
import { parseOption } from "./lib/run-options";

async function main(): Promise<void> {
  const documentOpt = parseOption(process.argv.slice(2), "--document");
  const question = documentOpt.rest.join(" ").trim();
  const documentPath = documentOpt.value;
  const documentText = documentPath ? readFileSync(documentPath, "utf-8") : undefined;
  if (!question && !documentText) throw new Error("用法：pnpm answer \"<问题>\" 或 pnpm answer --document <file>");

  const document: AnswerDocumentInput | undefined = documentText
    ? {
        title: basename(documentPath!),
        text: documentText,
        format: documentPath!.endsWith(".md") || documentPath!.endsWith(".markdown") ? "markdown" : "text",
      }
    : undefined;
  const result = await generateAnswer({ ...(question ? { question } : {}), ...(document ? { document } : {}) });
  console.log(JSON.stringify(result.answer, null, 2));
  console.log(`\n已保存：ai-runs/${result.runId}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
