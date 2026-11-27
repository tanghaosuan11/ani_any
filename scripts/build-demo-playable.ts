/**
 * 生成 player-web 播放的 playable：示意图示例 + golden 内容案例（按生产领域装配走 direction → composition → compile）。
 * 用法：pnpm build:demo
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { goldenCases, type GoldenCase } from "../tests/fixtures/golden";
import { compileContentCase, compileDiagramExample } from "./lib/demo-compile";
import { diagramExamples, type DiagramExample } from "./lib/diagram-examples";
import { deterministicProfile } from "./lib/profiles";

/** 内容案例：按生产的确定性路由选领域装配（与用户实际得到的画面一致）。 */
async function compileCase(caseData: GoldenCase): Promise<{ id: string; question: string; playable: string }> {
  const artifact = await compileContentCase(caseData.contentModel, caseData.question, deterministicProfile(caseData.question));
  return { id: caseData.id, question: caseData.question, playable: artifact.playable };
}

/** 示意图案例：铺满 1920×1080 舞台，补间轨道与讲解时长对齐（编译壳与 pnpm demo 共用）。 */
function compileDiagram(example: DiagramExample): { id: string; question: string; playable: string } {
  const { playable } = compileDiagramExample(example, {
    viewport: { width: 1920, height: 1080 },
    documentId: `demo-${example.id}`,
    snapshotId: "cs-diagram",
    contentFit: "fill",
  });
  return { id: example.id, question: example.question, playable };
}

async function main(): Promise<void> {
  // 示意图示例放前面，打开播放器就能看到。
  const playables = diagramExamples.map(compileDiagram);
  for (const caseData of goldenCases) {
    playables.push(await compileCase(caseData));
  }

  const out = join(process.cwd(), "apps", "player-web", "src", "demo-playable.ts");
  const content = `// 由 scripts/build-demo-playable.ts 生成（golden 案例按生产领域装配 → direction → composition → compile）。\nexport const demoPlayables = ${JSON.stringify(playables)};\n`;
  writeFileSync(out, content, "utf-8");
  console.log(`已生成 ${out}（${playables.length} 个案例）`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
