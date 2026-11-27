/**
 * 用本地 OpenCode Go（DeepSeek V4.1 Flash）跑 FigurePlan → domain-circuit → DiagramSpec。
 *
 * 用法：
 *   pnpm figure:plan "画一个电池、电阻、灯泡串联的电路"
 *   pnpm figure:plan --out tests/visual/__output__/llm-circuit.json "并联电路..."
 *
 * 私钥从 OpenCode 的本地 auth.json 读取（~/.local/share/opencode/auth.json），
 * 不会写日志、不会进产物。环境变量可覆盖：
 *   OPENCODE_GO_API_KEY / OPENCODE_GO_BASE_URL / OPENCODE_GO_MODEL / OPENCODE_SESSION_ID
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { compileCircuitFigure } from "@aniany/domains";
import { planFigure } from "@aniany/authoring";
import { CIRCUIT_EXAMPLE_PLAN, CIRCUIT_QUESTION, circuitPortResolver } from "@aniany/domains/profiles";
import { createOpenCodeGoChatModel } from "@aniany/models/opencode-go";

interface Args {
  question: string;
  domain: string;
  model?: string;
  out?: string;
  maxRepairs: number;
  temperature: number;
  compile: boolean;
}

function parseArgs(argv: string[]): Args {
  const positional: string[] = [];
  let domain = "circuit";
  let model: string | undefined;
  let out: string | undefined;
  let maxRepairs = 1;
  let temperature = 0;
  let compile = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--domain") domain = argv[++i] ?? domain;
    else if (arg === "--model") model = argv[++i];
    else if (arg === "--out") out = argv[++i];
    else if (arg === "--max-repairs") maxRepairs = Number(argv[++i] ?? maxRepairs);
    else if (arg === "--temperature") temperature = Number(argv[++i] ?? temperature);
    else if (arg === "--no-compile") compile = false;
    else positional.push(arg);
  }

  return {
    question: positional.join(" ").trim() || "画一个电池、电阻、灯泡串联的电路",
    domain,
    model,
    out,
    maxRepairs: Number.isFinite(maxRepairs) ? Math.max(0, maxRepairs) : 1,
    temperature: Number.isFinite(temperature) ? temperature : 0,
    compile,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const model = createOpenCodeGoChatModel({
    ...(args.model ? { model: args.model } : {}),
    temperature: args.temperature,
    maxRetries: 1,
    promptVersion: "figure-plan/1",
  });

  const result = await planFigure(model, {
    question: args.question,
    domain: args.domain,
    archetype: "schematic",
    examples: [{ question: CIRCUIT_QUESTION, plan: CIRCUIT_EXAMPLE_PLAN }],
    portResolver: circuitPortResolver,
    maxRepairs: args.maxRepairs,
    temperature: args.temperature,
    extraInstructions:
      "This is a middle-school physics circuit. Use battery/resistor/lamp/switch/ground/junction symbols when appropriate. Return raw JSON only, no Markdown fences.",
  });

  const errors = result.diagnostics.filter((d) => d.severity === "error" || d.severity === "blocking");
  console.log(JSON.stringify({ model: model.model, attempts: result.attempts, diagnostics: result.diagnostics, plan: result.plan }, null, 2));

  if (!args.compile) {
    if (errors.length > 0) process.exitCode = 1;
    return;
  }
  if (!result.plan || errors.length > 0) {
    console.error("FigurePlan 未通过校验，跳过电路编译。");
    process.exitCode = 1;
    return;
  }

  const circuit = compileCircuitFigure(result.plan);
  const circuitErrors = circuit.diagnostics.filter((d) => d.severity === "error" || d.severity === "blocking");
  console.error(`电路编译：symbols=${circuit.spec.symbols.length} connectors=${circuit.spec.connectors?.length ?? 0} diagnostics=${circuit.diagnostics.length}`);
  if (circuitErrors.length > 0) process.exitCode = 1;

  if (args.out) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, JSON.stringify({ plan: result.plan, spec: circuit.spec, diagnostics: circuit.diagnostics }, null, 2), "utf-8");
    console.error(`已写入 ${args.out}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? `运行失败：${err.message}` : String(err));
  process.exit(1);
});
