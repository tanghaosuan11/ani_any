import type { AnswerBlock, AnswerDocument } from "@aniany/contracts";
import type { HistoryRun } from "./history-panel";

export interface AnswerViewElements {
  dialog: HTMLDialogElement;
  title: HTMLElement;
  meta: HTMLElement;
  body: HTMLElement;
  close: HTMLButtonElement;
}

interface AnswerSource {
  document?: { id: string; title?: string; text: string; format: "text" | "markdown" };
  spans: Array<{ id: string; label?: string; text: string; start: number; end: number }>;
}

function confidenceLabel(answer: AnswerDocument): string {
  return answer.confidence === "high" ? "高置信" : answer.confidence === "low" ? "低置信" : "中等置信";
}

function citationText(citation: { sourceRef: string; label?: string; quote?: string; documentTitle?: string }): string {
  const where =
    [...new Set([citation.documentTitle, citation.label].filter((value): value is string => Boolean(value)))].join(" · ") ||
    citation.sourceRef.replace(/^span:/, "");
  if (!citation.quote) return where;
  const quote = citation.quote.length > 80 ? `${citation.quote.slice(0, 80)}…` : citation.quote;
  return `${where}：「${quote}」`;
}

function sourceBox(citation: AnswerDocument["citations"][number], source: AnswerSource | undefined): HTMLElement {
  const box = document.createElement("div");
  box.className = "answer-source-box";
  const heading = document.createElement("strong");
  heading.textContent = source?.document?.title ?? "原文";
  const text = document.createElement("p");
  text.className = "answer-source-text";
  const quote = citation.quote;
  const full = source?.document?.text;
  if (full && quote) {
    const index = full.indexOf(quote);
    if (index >= 0) {
      const mark = document.createElement("mark");
      mark.textContent = quote;
      text.append(full.slice(0, index), mark, full.slice(index + quote.length));
    } else {
      text.textContent = full;
    }
  } else {
    text.textContent = full ?? quote ?? "这次运行没有保存原文。";
  }
  box.append(heading, text);
  return box;
}

function renderBlock(block: AnswerBlock): HTMLElement {
  if (block.type === "paragraph") {
    const p = document.createElement("p");
    p.textContent = block.text;
    return p;
  }
  if (block.type === "list") {
    const ul = document.createElement("ul");
    for (const item of block.items) {
      const li = document.createElement("li");
      li.textContent = item;
      ul.append(li);
    }
    return ul;
  }
  if (block.type === "quote") {
    const quote = document.createElement("blockquote");
    quote.textContent = block.text;
    return quote;
  }
  const citation = document.createElement("p");
  citation.className = "answer-citation";
  citation.textContent = `来源：${citationText(block)}`;
  return citation;
}

/** 文本回答弹窗：只渲染 AnswerDocument，不参与动画播放。 */
export function mountAnswerView(el: AnswerViewElements): { open: (run: HistoryRun, answer: AnswerDocument) => void; close: () => void } {
  let currentRunId = "";
  let sourcePromise: Promise<AnswerSource | undefined> | undefined;

  const close = () => {
    if (el.dialog.open) el.dialog.close();
  };
  el.close.addEventListener("click", close);
  el.dialog.addEventListener("click", (event) => {
    if (event.target === el.dialog) close();
  });

  async function loadSource(runId: string): Promise<AnswerSource | undefined> {
    if (!sourcePromise) {
      sourcePromise = fetch(`/api/runs/source?runId=${encodeURIComponent(runId)}`)
        .then(async (response) => {
          const body = (await response.json()) as { ok?: boolean; source?: AnswerSource };
          return response.ok && body.ok ? body.source : undefined;
        })
        .catch(() => undefined);
    }
    return sourcePromise;
  }

  async function showCitation(citation: AnswerDocument["citations"][number]): Promise<void> {
    const runId = currentRunId;
    if (!runId) return;
    const source = await loadSource(runId);
    if (currentRunId !== runId) return;
    const box = sourceBox(citation, source);
    const existing = el.body.querySelector(".answer-source-box");
    if (existing) existing.replaceWith(box);
    else el.body.append(box);
    box.scrollIntoView({ block: "nearest" });
  }

  return {
    close,
    open(run, answer) {
      currentRunId = run.runId;
      sourcePromise = undefined;
      el.title.textContent = run.question || "文本回答";
      const parts = [run.model, run.createdAt ? new Date(run.createdAt).toLocaleString("zh-CN") : "", answer.confidence ? confidenceLabel(answer) : ""].filter(
        (part) => part
      );
      el.meta.textContent = parts.join(" · ");

      const blocks = answer.blocks.map(renderBlock);
      if (answer.citations.length > 0) {
        const heading = document.createElement("p");
        heading.className = "answer-citation";
        heading.textContent = "引用";
        const refs = document.createElement("ul");
        refs.className = "answer-citations";
        for (const citation of answer.citations) {
          const item = document.createElement("li");
          const button = document.createElement("button");
          button.type = "button";
          button.className = "answer-citation-link";
          button.textContent = citationText(citation);
          button.addEventListener("click", () => void showCitation(citation));
          item.append(button);
          refs.append(item);
        }
        blocks.push(heading, refs);
      }
      if (blocks.length === 0) {
        const empty = document.createElement("p");
        empty.className = "answer-empty";
        empty.textContent = "这次运行没有可展示的回答内容。";
        blocks.push(empty);
      }
      el.body.replaceChildren(...blocks);
      el.body.scrollTop = 0;
      if (!el.dialog.open) el.dialog.showModal();
    },
  };
}
