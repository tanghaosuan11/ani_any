/** 真机帧率验收：reset → 采样 → framestats → 结论。用法见 README「真机验收」。 */
import { execFileSync } from "node:child_process";
import { formatFrameStats, parseFrameStats, parseJankSummary } from "./lib/frame-stats";

interface Options {
  pkg: string;
  seconds: number;
  hz: number;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { pkg: "com.anonymous.anianymobile", seconds: 20, hz: 120 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--pkg" && next) options.pkg = next;
    if (arg === "--wait" && next) options.seconds = Number(next);
    if (arg === "--hz" && next) options.hz = Number(next);
  }
  return options;
}

function adb(args: string[]): string {
  return execFileSync("adb", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

const options = parseArgs(process.argv.slice(2));

try {
  const devices = adb(["devices"]).trim().split(/\r?\n/).slice(1).filter(Boolean);
  if (devices.length === 0) {
    console.error("没有连接的设备：先插上 USB / 开 adb 调试，`adb devices` 能看到再跑。");
    process.exit(1);
  }

  adb(["shell", "dumpsys", "gfxinfo", options.pkg, "reset"]);
  console.log(`已重置 ${options.pkg} 的帧统计。现在请在手机上播放「时间轴」用例，${options.seconds} 秒后自动取数……`);
  await new Promise((resolve) => setTimeout(resolve, options.seconds * 1000));

  const output = adb(["shell", "dumpsys", "gfxinfo", options.pkg, "framestats"]);
  const stats = parseFrameStats(output, options.hz);
  const summary = parseJankSummary(output);

  console.log("");
  if (summary) console.log(`系统摘要：janky ${summary.janky} 帧（${(summary.ratio * 100).toFixed(1)}%）`);
  if (stats) console.log(`逐帧统计：${formatFrameStats(stats)}`);
  if (!stats && !summary) {
    console.log("没取到帧数据：确认包名正确、期间确实在播放，且设备版本支持 gfxinfo framestats。");
    process.exit(2);
  }
  if (stats) {
    const verdict = stats.jankyRatio <= 0.05 ? "✅ 通过（≤5% 超预算帧）" : "❌ 未通过（>5% 超预算帧）";
    console.log(`结论：${verdict}`);
  }
} catch (error) {
  console.error(`执行 adb 失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
