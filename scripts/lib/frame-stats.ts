/** `dumpsys gfxinfo framestats` → 逐帧耗时；FrameTimeline 的 intended vsync → frame completed 才是掉帧。 */

export interface FrameStats {
  /** 统计到的帧数（只算完成的帧）。 */
  frames: number;
  /** 超过一个 vsync 周期的帧数。 */
  janky: number;
  jankyRatio: number;
  /** 单帧耗时（ms）：中位 / p90 / p95 / p99 / 最大。 */
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  max: number;
  /** 判定用的预算（ms）：120Hz = 8.3，60Hz = 16.6。 */
  budget: number;
}

/** gfxinfo 摘要里的 `Janky frames: 12 (3.45%)`。 */
export function parseJankSummary(output: string): { janky: number; ratio: number } | null {
  const match = /Janky frames:\s*(\d+)\s*\(([\d.]+)%\)/.exec(output);
  return match ? { janky: Number(match[1]), ratio: Number(match[2]) / 100 } : null;
}

/**
 * 解析 `---PROFILEDATA---` 之间的 CSV 段。列名按表头取，不依赖列序（不同 Android 版本会加列）。
 * 没有 FrameTimeline 数据时返回 null（老版本只有摘要）。
 */
export function parseFrameStats(output: string, refreshHz: number): FrameStats | null {
  const budget = 1000 / refreshHz;
  const durations: number[] = [];
  const lines = output.split(/\r?\n/);
  let header: string[] | null = null;

  for (const line of lines) {
    const text = line.trim();
    if (text.startsWith("---PROFILEDATA---")) {
      header = null;
      continue;
    }
    if (!text) continue;
    const cells = text.split(",").map((cell) => cell.trim());
    if (!header) {
      if (cells.includes("Flags") && cells.includes("FrameCompleted")) header = cells;
      continue;
    }
    if (cells.length !== header.length) continue;
    const row = new Map(header.map((name, i) => [name, cells[i] ?? ""]));
    const flags = Number(row.get("Flags"));
    if (Number.isNaN(flags) || (flags & 1) === 0) continue;
    const intended = Number(row.get("IntendedVsync"));
    const completed = Number(row.get("FrameCompleted"));
    if (!Number.isFinite(intended) || !Number.isFinite(completed) || completed < intended) continue;
    durations.push((completed - intended) / 1e6);
  }

  if (durations.length === 0) return null;
  durations.sort((a, b) => a - b);
  const at = (q: number): number => durations[Math.min(durations.length - 1, Math.floor(durations.length * q))]!;
  const janky = durations.filter((value) => value > budget).length;
  return {
    frames: durations.length,
    janky,
    jankyRatio: janky / durations.length,
    p50: at(0.5),
    p90: at(0.9),
    p95: at(0.95),
    p99: at(0.99),
    max: durations[durations.length - 1]!,
    budget,
  };
}

/** 一行结论，给命令行用。 */
export function formatFrameStats(stats: FrameStats): string {
  const ms = (value: number): string => value.toFixed(2);
  return (
    `${stats.frames} 帧 | 超预算 ${stats.janky}（${(stats.jankyRatio * 100).toFixed(1)}%）` +
    ` | p50 ${ms(stats.p50)} / p90 ${ms(stats.p90)} / p95 ${ms(stats.p95)} / max ${ms(stats.max)} ms` +
    ` | 预算 ${ms(stats.budget)} ms`
  );
}
