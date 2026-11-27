/**
 * 调试器 UI 冒烟用例（只读，不写 ai-runs）。
 * 入口：scripts/debugger-smoke.ts。失败会打印 FAIL 并以 1 退出。
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.DEBUGGER_URL ?? "http://127.0.0.1:3459";

interface RunInfo {
  runId: string;
  status?: string;
  compiledOk?: boolean;
  question?: string;
}

interface FillInteraction {
  kind?: string;
  payload?: { pauseAt?: number };
}

async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 30_000, stepMs = 300): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await Promise.resolve(predicate()).catch(() => false);
    if (value) return true;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  return false;
}

export async function runSmoke(): Promise<number> {
  const runs = (await (await fetch(`${base}/api/runs`)).json()) as RunInfo[];
  const fixtures = (await (await fetch(`${base}/api/runs?source=fixture`)).json()) as RunInfo[];
  if (runs.length === 0 && fixtures.length === 0) {
    console.error("没有可用的 run / fixture：先跑一次 pnpm generate 或冻结 fixture。");
    return 1;
  }

  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1680, height: 1020 } });
  page.setDefaultTimeout(8000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(String(error).slice(0, 200)));
  let failed = 0;
  const check = (name: string, ok: boolean, detail = ""): void => {
    if (!ok) failed += 1;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` · ${detail}` : ""}`);
  };
  const hasNodesTab = (): Promise<boolean> =>
    page.getByRole("tab", { name: /节点（/ }).count().then((count) => count > 0);

  /** 写路径单独抽出来，保证临时 run 一定会被清理。 */
  const smokeWriteFlow = async (): Promise<void> => {
    const created = (await (
      await fetch(`${base}/api/offline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "冒烟临时题：1+1=?" }),
      })
    ).json()) as { runId?: string };
    const runId = created.runId;
    if (!runId) {
      check("临时 run 可编辑", false, "离线试跑没有返回 runId");
      return;
    }
    try {
      await page.goto(`${base}/#run=${encodeURIComponent(runId)}&stage=knowledge`, { waitUntil: "domcontentloaded" });
      const editable = await waitFor(async () => (await page.getByRole("button", { name: "编辑产物" }).count()) > 0, 40_000);
      check("临时 run 可编辑", editable);
      if (!editable) return;

      await page.getByRole("button", { name: "编辑产物" }).click();
      await page.waitForTimeout(500);
      const textarea = page.locator("main textarea").first();
      const payload = JSON.parse(await textarea.inputValue()) as { claims?: Array<{ text?: string }> };
      const claim = payload.claims?.[0];
      if (!claim) {
        check("编辑保存并报下游", false, "knowledge 产物没有 claims");
        return;
      }
      claim.text = `${claim.text ?? ""}（冒烟）`;
      await textarea.fill(JSON.stringify(payload, null, 2));
      await page.waitForTimeout(400);
      await page.locator("main button").filter({ hasText: /保存（先验证下游）/ }).click();
      const saved = await waitFor(async () => /产物已保存/.test(await page.locator("main").innerText()), 30_000);
      check("编辑保存并报下游", saved && /下游变化|下游产物无变化/.test(await page.locator("main").innerText()));

      await page.locator("aside button").filter({ hasText: /^编辑$/ }).click();
      check("审计记录这次编辑", await waitFor(async () => /共 1 次/.test(await page.locator("main").innerText()), 15_000));

      await page.locator("aside button").filter({ hasText: /^knowledge$/ }).click();
      const revertReady = await waitFor(async () => (await page.getByRole("button", { name: "撤销上次编辑" }).count()) > 0, 20_000);
      if (revertReady) {
        await page.getByRole("button", { name: "撤销上次编辑" }).click();
        await waitFor(async () => /产物已保存/.test(await page.locator("main").innerText()), 30_000);
      }
      check("撤销上次编辑", revertReady);
    } finally {
      cleanupRun(runId);
    }
  };

  try {
    const runTarget = runs.find((run) => run.status === "completed" && run.compiledOk !== false) ?? runs[0];
    const fixtureTarget = fixtures[0];
    const target = runTarget ?? fixtureTarget;
    if (!target) {
      console.error("没有可用的 run / fixture。");
      return 1;
    }
    const sourceParam = runTarget ? "" : "&source=fixture";
    const useRuns = Boolean(runTarget);

    // 1. 深链恢复 + compile 渲染
    await page.goto(`${base}/#run=${encodeURIComponent(target.runId)}&stage=compile${sourceParam}`, {
      waitUntil: "domcontentloaded",
    });
    check("深链打开 compile", await waitFor(hasNodesTab, 40_000));
    const hash = decodeURIComponent(await page.evaluate(() => location.hash));
    check("hash 保留 run/stage", hash.includes(target.runId) && hash.includes("stage=compile"));

    // 2. 诊断 / 编辑入口
    await page.locator("aside button").filter({ hasText: /^诊断$/ }).click();
    const diagnoseReady = await waitFor(async () => /没有明显问题|发现 \d+ 个错误/.test(await page.locator("main").innerText()));
    check("诊断面板", diagnoseReady);
    check("侧栏有编辑审计入口", (await page.locator("aside button").filter({ hasText: /^编辑$/ }).count()) === 1);

    // 3. 产物图
    await page.locator("aside button").filter({ hasText: /^产物图$/ }).click();
    check("产物图", await waitFor(async () => /节点|产物/.test(await page.locator("main").innerText())));

    // 3.5 任意两产物对比
    await page.locator("aside button").filter({ hasText: /^产物对比$/ }).click();
    check("产物对比面板", await waitFor(async () => /产物对比/.test(await page.locator("main").innerText())));
    await page.getByRole("main").getByRole("button", { name: "对比", exact: true }).click();
    check(
      "产物对比结果",
      await waitFor(async () => /(变化（\d+）|完全一致)/.test(await page.locator("main").innerText()), 30_000)
    );

    // B 侧换阶段后重新对比
    const combos = page.getByRole("main").getByRole("combobox");
    if ((await combos.count()) >= 4) {
      await combos.nth(3).click();
      const direction = page.getByRole("option", { name: "direction", exact: true });
      if (await direction.count()) {
        await direction.first().click();
        await page.getByRole("main").getByRole("button", { name: "对比", exact: true }).click();
        check(
          "产物对比可换阶段",
          await waitFor(async () => /B[\s\S]{0,60}direction/.test(await page.locator("main").innerText()), 30_000)
        );
      } else {
        check("产物对比可换阶段", false, "没有 direction 选项");
      }
    }

    // 4. 搜索/命令面板
    await page.keyboard.press("Meta+k");
    check("搜索/命令面板", await waitFor(async () => /搜索|命令/.test(await page.locator("body").innerText())));
    await page.keyboard.press("Escape");

    // 5. fixture 来源只读
    if (fixtures.length > 0) {
      const toggle = page.locator("aside button").filter({ hasText: /^(runs|fixture)$/ }).first();
      if ((await toggle.innerText()).trim() === "runs") {
        await toggle.click();
        await page.waitForTimeout(1500);
      }
      await page.locator("aside button").filter({ hasText: /^compile$/ }).first().click();
      check("fixture 来源可读", await waitFor(hasNodesTab, 40_000));
      const editButton = await page.getByRole("button", { name: "编辑产物" }).count();
      check("fixture 只读（无编辑按钮）", editButton === 0);

      // 切回 runs，避免后续用 ai-run id 时还在 fixture 来源
      if (useRuns) {
        await page.locator("aside button").filter({ hasText: /^fixture$/ }).first().click();
        await page.waitForTimeout(1500);
      }
    }

    // 6. 交互填写（只改内存状态）：找一个带 fill 交互的 run
    if (useRuns) {
      const interaction = await findFillRun();
      if (!interaction) {
        console.log("SKIP 交互提交反馈 · 前几个 run 里没有 fill 交互");
      } else {
        await page.goto(`${base}/#run=${encodeURIComponent(interaction.runId)}&stage=compile`, { waitUntil: "domcontentloaded" });
        const ready = await waitFor(hasNodesTab, 40_000);
        if (!ready) {
          check("交互提交反馈", false, "compile 没加载出来");
        } else {
          await page.locator("input[type=range]").first().evaluate((el, at) => {
            const input = el as HTMLInputElement;
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
            setter?.call(input, String(Math.min(Number(input.max), at + 200)));
            input.dispatchEvent(new Event("input", { bubbles: true }));
          }, interaction.pauseAt);
          await page.waitForTimeout(2500);
          const inputs = page.locator("main input:not([type=search]):not([type=range])");
          const count = await inputs.count();
          for (let index = 0; index < count; index++) {
            await inputs.nth(index).fill("10");
            await page.waitForTimeout(200);
          }
          const submit = page.locator("main button").filter({ hasText: /提交|确认/ }).first();
          if (await submit.count()) await submit.evaluate((el) => (el as HTMLElement).click());
          const gotFeedback = await waitFor(async () => /正确|错误/.test(await page.locator("main").innerText()), 10_000);
          check("交互提交反馈", count > 0 && gotFeedback, count > 0 ? `pauseAt ${interaction.pauseAt}` : "没有找到交互输入框");
        }
      }
    }

    // 7. 写路径：离线建临时 run → 编辑保存 → 审计 → 撤销 → 清理
    if (useRuns) {
      await smokeWriteFlow();
    }

    check("无 pageerror", pageErrors.length === 0, pageErrors[0] ?? "");
  } finally {
    await browser.close();
  }

  console.log(failed === 0 ? "冒烟全部通过" : `冒烟失败 ${failed} 项`);
  return failed;
}

/** 只在本机服务上清理冒烟创建的 run；远端服务不动数据。 */
function cleanupRun(runId: string): void {
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(base)) return;
  rmSync(join(process.cwd(), "ai-runs", runId), { recursive: true, force: true });
}

/** 前几个 run 里找一份含 fill 交互的 compile（冒烟不写盘，只读产物）。 */
async function findFillRun(): Promise<{ runId: string; pauseAt: number } | undefined> {
  const runs = (await (await fetch(`${base}/api/runs`)).json()) as RunInfo[];
  for (const run of runs.slice(0, 30)) {
    try {
      const response = await fetch(`${base}/api/runs/${encodeURIComponent(run.runId)}/stages/compile`);
      if (!response.ok) continue;
      const stage = (await response.json()) as { envelope?: { payload?: { playable?: unknown } } };
      const playable = stage.envelope?.payload?.playable;
      if (typeof playable !== "string") continue;
      const doc = JSON.parse(playable) as { interactions?: FillInteraction[] };
      const fills = (doc.interactions ?? []).filter((interaction) => interaction.kind === "fill");
      const pauseAt = fills
        .map((interaction) => interaction.payload?.pauseAt)
        .filter((value): value is number => typeof value === "number")
        .sort((a, b) => a - b)[0];
      if (fills.length > 0 && pauseAt !== undefined) return { runId: run.runId, pauseAt };
    } catch {
      // 打不开的 run 跳过。
    }
  }
  return undefined;
}
