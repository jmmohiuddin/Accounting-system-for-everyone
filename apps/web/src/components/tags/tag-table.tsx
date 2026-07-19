import type { TagDto } from '@nfos/shared';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';

export interface TagTableProps {
  tags: TagDto[];
  onRename: (tag: TagDto) => void;
  onArchive: (tag: TagDto) => void;
}

/** No detail page — a tag has nothing to drill into beyond its own name
 * and status, so every action happens inline, unlike Money Accounts. */
export function TagTable({ tags, onRename, onArchive }: TagTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tags.map((tag) => (
          <TableRow key={tag.id}>
            <TableCell>{tag.name}</TableCell>
            <TableCell>
              {tag.archivedAt ? (
                <Badge variant="secondary">Archived</Badge>
              ) : (
                <Badge variant="success">Active</Badge>
              )}
            </TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => onRename(tag)}>
                  Rename
                </Button>
                {!tag.archivedAt && (
                  <Button variant="outline" size="sm" onClick={() => onArchive(tag)}>
                    Archive
                  </Button>
                )}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
