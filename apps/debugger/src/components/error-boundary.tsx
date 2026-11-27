import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

interface State {
  error: Error | null;
  info: string;
}

/** 兜底：任何渲染异常都不该让 Debugger 白屏，至少把错误和堆栈留在页面上。 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null, info: "" };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Debugger 渲染失败", error, info.componentStack);
    this.setState({ info: info.componentStack ?? "" });
  }

  override render(): ReactNode {
    const { error, info } = this.state;
    if (!error) return this.props.children;
    const report = `${error.message}\n\n${error.stack ?? ""}\n\n组件栈：${info}`;
    return (
      <div className="flex h-screen items-start justify-center bg-background p-8">
        <div className="w-[720px] max-w-full rounded-xl border border-destructive/40 bg-card p-5 shadow-sm">
          <h1 className="text-sm font-semibold text-destructive">Debugger 渲染失败</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            页面没有白屏：把下面的错误贴给开发者，或者点「重新加载」。当前 run 不会丢。
          </p>
          <pre className="mt-3 max-h-[46vh] overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
            {report}
          </pre>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => void navigator.clipboard.writeText(report)}>
              复制错误
            </Button>
            <Button size="sm" variant="secondary" onClick={() => location.reload()}>
              重新加载
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
