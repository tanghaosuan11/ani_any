/**
 * Director audit：只读扫描 ai-runs 的中间产物，输出 Phase -1/0/1 需要的基线报告。
 *
 * 用法：
 *   pnpm director:audit                 # 人类可读表格
 *   pnpm director:audit --json          # 机器可读
 *   pnpm director:audit --runs a,b,c    # 指定 run
 *   pnpm director:audit --must-explain c1,c2
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ArtifactEnvelope,
  ArtifactRef,
  ContentModel,
  DirectionPlan,
  FigurePlanBundle,
  FlowPlanBundle,
  KnowledgePack,
  SceneRepresentation,
  ScenarioBundle,
} from "@aniany/contracts";
import { contentStats, validateContent, type ContentAudit } from "@aniany/authoring";
import { snapshotContentModel, snapshotDirectionPlan, snapshotSceneRepresentation, validateComposition } from "@aniany/debug-core";

interface Args {
  json: boolean;
  replayable: boolean;
  snapshots: boolean;
  select: boolean;
  runs?: string[];
  mustExplain: string[];
  dir: string;
  out?: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { json: false, replayable: false, snapshots: false, select: false, mustExplain: [], dir: join(process.cwd(), "ai-runs") };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    if (arg === "--json") args.json = true;
    else if (arg === "--replayable") args.replayable = true;
    else if (arg === "--snapshots") args.snapshots = true;
    else if (arg === "--select") args.select = true;
    else if (arg === "--runs") args.runs = (argv[++index] ?? "").split(",").filter(Boolean);
    else if (arg === "--must-explain") args.mustExplain = (argv[++index] ?? "").split(",").filter(Boolean);
    else if (arg === "--dir") args.dir = argv[++index] ?? args.dir;
    else if (arg === "--out") args.out = argv[++index];
  }
  return args;
}

interface Manifest {
  outputs?: Record<string, ArtifactRef>;
  stageRuns?: Array<{ stageId: string; status: string; implementationVersion?: string }>;
}

interface RunAudit {
  runId: string;
  question: string;
  kind?: string;
  versions: Record<string, string | undefined>;
  artifacts: { source: boolean; knowledge: boolean; contentModel: boolean; direction: boolean; composition: boolean };
  content?: ContentAudit;
  knowledgeModel?: { provider: string; model: string; promptVersion: string };
  units?: number;
  unitClaims?: number;
  unitMissingClaims?: string[];
  scenes?: number;
  beats?: number;
  roles: string[];
  sceneNodes?: number;
  capabilityGaps?: string[];
  invariants?: Array<{ code: string; severity: string; targetRef?: string }>;
  contentSnapshot?: unknown;
  directionSnapshot?: unknown;
  sceneSnapshot?: unknown;
  errors: string[];
}

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as T;
  } catch {
    return undefined;
  }
}

function readPayload<T>(dir: string, ref: ArtifactRef | undefined): T | undefined {
  if (!ref) return undefined;
  const envelope = readJson<ArtifactEnvelope<T>>(join(dir, "artifacts", `${ref.contentHash}.json`));
  return envelope?.payload;
}

function runIds(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "runs", `${entry.name}.json`)))
    .map((entry) => entry.name)
    .sort();
}

function auditRun(dir: string, runId: string, mustExplain: string[], snapshots: boolean): RunAudit {
  const root = join(dir, runId);
  const manifest = readJson<Manifest>(join(root, "runs", `${runId}.json`));
  const meta = readJson<{ question?: string }>(join(root, "meta.json"));
  const versions = Object.fromEntries(
    (manifest?.stageRuns ?? []).map((stage) => [stage.stageId, stage.implementationVersion])
  );
  const output = manifest?.outputs ?? {};
  const knowledge = readPayload<KnowledgePack>(root, output.knowledge);
  const contentModel = readPayload<ContentModel>(root, output["content-model"]);
  const direction = readPayload<DirectionPlan>(root, output.direction);
  const composition = readPayload<SceneRepresentation>(root, output.composition);
  const figure = readPayload<FigurePlanBundle>(root, output["figure-plan"]);
  const scenario = readPayload<ScenarioBundle>(root, output.scenario);
  const flow = readPayload<FlowPlanBundle>(root, output["flow-plan"]);

  const row: RunAudit = {
    runId,
    question: meta?.question ?? "",
    roles: [],
    versions,
    artifacts: {
      source: Boolean(output.source),
      knowledge: Boolean(knowledge),
      contentModel: Boolean(contentModel),
      direction: Boolean(direction),
      composition: Boolean(composition),
    },
    errors: [],
  };
  if (!contentModel) {
    row.errors.push("缺少 content-model 产物");
    return row;
  }
  row.kind = contentModel.kind;
  if (snapshots) row.contentSnapshot = snapshotContentModel(contentModel);
  if (knowledge?.modelProvenance) row.knowledgeModel = knowledge.modelProvenance;
  if (knowledge?.explanationUnits) {
    row.units = knowledge.explanationUnits.length;
    const unitClaims = new Set(knowledge.explanationUnits.flatMap((unit) => unit.claimRefs));
    row.unitClaims = unitClaims.size;
    row.unitMissingClaims = knowledge.claims.map((claim) => claim.id).filter((id) => !unitClaims.has(id));
  }
  row.content = knowledge
    ? validateContent(knowledge, contentModel, mustExplain)
    : {
        stats: contentStats(contentModel),
        mustExplain: { covered: [], missing: mustExplain },
        chain: { covered: [], missing: mustExplain, chains: 0, unknown: [] },
        diagnostics: [],
      };
  if (direction) {
    const snapshot = snapshotDirectionPlan(direction);
    if (snapshots) row.directionSnapshot = snapshot;
    row.scenes = snapshot.scenes.length;
    row.beats = snapshot.scenes.reduce((sum, scene) => sum + scene.beats.length, 0);
    row.roles = [...new Set(snapshot.scenes.map((scene) => scene.role))];
  }
  if (composition) {
    const snapshot = snapshotSceneRepresentation(composition);
    if (snapshots) row.sceneSnapshot = snapshot;
    row.scenes = row.scenes ?? snapshot.scenes.length;
    row.sceneNodes = snapshot.scenes.reduce((sum, scene) => sum + scene.nodes.length, 0);
    row.capabilityGaps = snapshot.capabilityGaps;
  }
  if (direction) {
    row.invariants = validateComposition({
      direction,
      contentModel,
      ...(composition ? { scene: composition } : {}),
      ...(figure ? { figure } : {}),
      ...(scenario ? { scenario } : {}),
      ...(flow ? { flow } : {}),
    }).map((item) => ({ code: item.code, severity: item.severity, ...(item.targetRef ? { targetRef: item.targetRef } : {}) }));
  }
  return row;
}


type Archetype = "mechanism" | "procedural" | "computed" | "other";

function archetypeOf(row: RunAudit): Archetype {
  if (!row.question) return "other";
  if (row.kind === "computed") return "computed";
  if (row.kind === "procedural") return "procedural";
  if (/为什么|如何|机制|原理|影响|供需|天空|光合|效应|作用/.test(row.question)) return "mechanism";
  return "other";
}

function versionScore(row: RunAudit): number {
  return Number.parseInt(row.versions.knowledge ?? "0", 10) || 0;
}

/** 选 2 机制 + 2 procedural + 2 computed；不足时用其他可重放样本补齐，但标出缺口。 */
function selectBaseline(rows: RunAudit[]): { selected: RunAudit[]; missing: string[] } {
  const candidates = rows
    .filter((row) => row.artifacts.composition && row.artifacts.source && row.artifacts.knowledge && row.artifacts.contentModel && row.artifacts.direction)
    .sort((a, b) => versionScore(b) - versionScore(a) || a.runId.localeCompare(b.runId));
  const selected: RunAudit[] = [];
  const seenQuestions = new Set<string>();
  const missing: string[] = [];
  for (const archetype of ["mechanism", "procedural", "computed"] as const) {
    const group = candidates.filter((row) => archetypeOf(row) === archetype);
    let picked = 0;
    for (const row of group) {
      const question = row.question.trim();
      if (!question || seenQuestions.has(question)) continue;
      selected.push(row);
      seenQuestions.add(question);
      picked++;
      if (picked >= 2) break;
    }
    if (picked < 2) missing.push(`${archetype} ${picked}/2`);
  }
  for (const row of candidates) {
    if (selected.length >= 8) break;
    const question = row.question.trim();
    if (!question || seenQuestions.has(question)) continue;
    selected.push(row);
    seenQuestions.add(question);
  }
  return { selected, missing };
}

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function printHuman(rows: RunAudit[], args: Args): void {
  const replayable = rows.filter(
    (row) => row.artifacts.source && row.artifacts.knowledge && row.artifacts.contentModel && row.artifacts.direction
  );
  const withComposition = rows.filter((row) => row.artifacts.composition);
  console.log(`runs: ${rows.length}`);
  console.log(`direction 可重放（source/knowledge/content-model/direction）: ${replayable.length}/${rows.length}`);
  console.log(`有 scene-representation: ${withComposition.length}/${rows.length}`);
  console.log("");
  for (const row of rows) {
    const stats = row.content?.stats;
    const diagnostics = row.content?.diagnostics ?? [];
    const errors = diagnostics.filter((item) => item.severity === "error").length;
    const warnings = diagnostics.filter((item) => item.severity === "warning").length;
    console.log(
      [
        row.runId.slice(-10),
        (row.question || "").slice(0, 14).padEnd(14),
        (row.kind ?? "?").padEnd(11),
        `K${row.versions.knowledge ?? "?"}/C${row.versions["content-model"] ?? "?"}/D${row.versions.direction ?? "?"}`,
        row.knowledgeModel ? `model ${row.knowledgeModel.model}` : "",
        `steps ${stats?.steps ?? "?"}`,
        row.units !== undefined ? `units ${row.units}${row.unitClaims !== undefined ? `/${row.unitClaims}c` : ""}` : "",
        `claim ${stats ? formatPercent(stats.claimRefCoverage) : "?"}`,
        `rel ${stats ? formatPercent(stats.relationCoverage) : "?"}`,
        `scenes ${row.scenes ?? "?"}`,
        `beats ${row.beats ?? "?"}`,
        row.roles.join("/") || "-",
        errors > 0 ? `errors ${errors}` : "",
        warnings > 0 ? `warn ${warnings}` : "",
        row.capabilityGaps?.length ? `gaps ${row.capabilityGaps.length}` : "",
        row.invariants?.some((item) => item.severity === "error") ? `inv err ${row.invariants.filter((item) => item.severity === "error").length}` : "",
        row.invariants?.some((item) => item.severity === "warning") ? `inv warn ${row.invariants.filter((item) => item.severity === "warning").length}` : "",
        args.mustExplain.length > 0 && row.content ? `chain ${row.content.chain.chains}/unknown ${row.content.chain.unknown.length}` : "",
      ]
        .filter(Boolean)
        .join(" | ")
    );
  }
  if (args.mustExplain.length > 0) {
    const missing = rows.flatMap((row) => (row.content?.mustExplain.missing ?? []).map((id) => `${row.runId}:${id}`));
    console.log("");
    console.log(`must-explain 缺失: ${missing.length === 0 ? "无" : missing.join(", ")}`);
  }
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const ids = args.runs ?? runIds(args.dir);
  let rows = ids.map((runId) => auditRun(args.dir, runId, args.mustExplain, args.snapshots));
  if (args.replayable) {
    rows = rows.filter((row) => row.artifacts.source && row.artifacts.knowledge && row.artifacts.contentModel && row.artifacts.direction);
  }
  const selection = args.select ? selectBaseline(rows) : undefined;
  const payload = { dir: args.dir, rows, ...(selection ? { selected: selection.selected, missing: selection.missing } : {}) };
  if (args.out) {
    writeFileSync(args.out, JSON.stringify(payload, null, 2), "utf-8");
    console.log(`wrote ${args.out} (${rows.length} runs)`);
    return;
  }
  if (args.json) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }
  printHuman(rows, args);
  if (selection) {
    console.log("");
    console.log(`Phase 0 候选 baseline: ${selection.selected.length}/8${selection.missing.length > 0 ? `（缺口：${selection.missing.join("，")}）` : ""}`);
    for (const row of selection.selected) {
      console.log(`  ${row.runId} | ${row.question.slice(0, 28)} | ${archetypeOf(row)} | K${row.versions.knowledge ?? "?"}`);
    }
    console.log("下一步：填 must-explain，再用 --out 导出；不要直接把这批当已冻结 baseline。");
  }
}

main();
