import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { JsonTree } from "./json-tree";

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("text-muted-foreground text-xs", className)}>{children}</div>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mt-3.5 mb-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground first:mt-0">{children}</h3>;
}

export function ErrorBox({ children }: { children: string }) {
  return (
    <div className="my-2 rounded-md border border-red-400/40 bg-red-400/10 px-2.5 py-2 font-mono text-xs whitespace-pre-wrap text-red-700">
      {children}
    </div>
  );
}

export function KvGrid({ rows, single }: { rows: Array<[string, string | number]>; single?: boolean }) {
  return (
    <div className={cn("grid gap-x-4 gap-y-0.5", single ? "grid-cols-1" : "grid-cols-[repeat(auto-fill,minmax(220px,1fr))]")}>
      {rows.map(([key, value]) => (
        <div key={key} className="flex min-w-0 items-baseline gap-2 text-[11.5px]">
          <b className="w-24 shrink-0 font-normal text-muted-foreground">{key}</b>
          <span className="min-w-0 break-words text-foreground">{value}</span>
        </div>
      ))}
    </div>
  );
}

export function PreBlock({ text }: { text: string }) {
  return (
    <pre className="my-1 max-h-80 overflow-auto rounded-md border bg-muted/50 p-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">
      {text}
    </pre>
  );
}

export function LabeledPre({ title, text }: { title: string; text: string }) {
  return (
    <details className="my-1">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{title}</summary>
      <PreBlock text={text} />
    </details>
  );
}

export function LabeledJson({ title, value }: { title: string; value: unknown }) {
  return (
    <details className="my-1">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{title}</summary>
      <JsonTree value={value} openDepth={0} />
    </details>
  );
}
