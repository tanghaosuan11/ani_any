import type { Diagnostic } from "@aniany/contracts";
import { isRecord, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Muted } from "./common";

export function isDiagnostic(value: unknown): value is Diagnostic {
  return (
    isRecord(value) &&
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    (value.severity === "info" || value.severity === "warning" || value.severity === "error" || value.severity === "blocking")
  );
}

const SEVERITY_CLASS: Record<Diagnostic["severity"], string> = {
  info: "text-muted-foreground",
  warning: "text-amber-700",
  error: "text-red-700",
  blocking: "text-red-700 font-semibold",
};

export function DiagnosticsTable({ items, onPick }: { items: readonly unknown[]; onPick?(targetRef: string): void }) {
  const diagnostics = items.filter(isDiagnostic);
  if (diagnostics.length === 0) return <Muted>无诊断</Muted>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>severity</TableHead>
          <TableHead>code</TableHead>
          <TableHead>message</TableHead>
          <TableHead>targetRef</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {diagnostics.map((item, index) => {
          const ref = item.targetRef ?? "";
          return (
            <TableRow key={index}>
              <TableCell className={SEVERITY_CLASS[item.severity]}>{item.severity}</TableCell>
              <TableCell className="font-mono text-xs">{item.code}</TableCell>
              <TableCell className={cn("whitespace-pre-wrap")}>{item.message}</TableCell>
              <TableCell className="font-mono text-xs">
                {ref && onPick ? (
                  <Button variant="link" size="sm" className="h-auto p-0 font-mono text-xs" onClick={() => onPick(ref)}>
                    {ref}
                  </Button>
                ) : (
                  ref
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
