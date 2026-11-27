import type { ArtifactDiffChange } from "@aniany/debug-contracts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Muted } from "./common";

export function ChangeTable({ changes }: { changes: readonly ArtifactDiffChange[] }) {
  if (changes.length === 0) return <Muted>两个产物完全一致。</Muted>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>path</TableHead>
          <TableHead>kind</TableHead>
          <TableHead>before</TableHead>
          <TableHead>after</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {changes.map((change, index) => (
          <TableRow key={`${change.path}:${index}`}>
            <TableCell className="font-mono text-[11px]">{change.path}</TableCell>
            <TableCell className="text-[11px]">{change.kind}</TableCell>
            <TableCell className="max-w-72 truncate text-[11px] text-muted-foreground" title={change.before}>
              {change.before ?? "-"}
            </TableCell>
            <TableCell className="max-w-72 truncate text-[11px]" title={change.after}>
              {change.after ?? "-"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
