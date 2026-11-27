import * as React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "@/components/error-boundary";

// 热重载：esbuild rebuild（seq 变化）或 tsx watch 重启（断线后重连）都刷新页面。
{
  let baseline: number | null = null;
  let disconnected = false;
  const events = new EventSource("/api/watch");
  events.onmessage = (event) => {
    const seq = Number(event.data);
    if (baseline === null) {
      baseline = seq;
      return;
    }
    if (seq !== baseline) location.reload();
  };
  events.addEventListener("build-error", (event) => {
    try {
      const message = (JSON.parse((event as MessageEvent).data as string) as { message?: string }).message;
      window.dispatchEvent(new CustomEvent("aniany:build-error", { detail: message ?? "前端构建失败" }));
    } catch {
      // 坏事件忽略，保留当前页面。
    }
  });
  events.onerror = () => {
    disconnected = true;
  };
  events.onopen = () => {
    if (disconnected) location.reload();
  };
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
