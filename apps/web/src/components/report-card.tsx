import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * One entry in a report listing (Architecture §26 — P&L, Money Snapshot,
 * Founder Equity Statement, Asset Register, Reconciliation Archive, etc. are
 * each a ReportCard in the Reports screen). Presentational only — the
 * action's actual behavior (open, export) is supplied by the caller.
 */
export interface ReportCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function ReportCard({
  icon: Icon,
  title,
  description,
  actionLabel = 'View',
  onAction,
}: ReportCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3 space-y-0">
        <div className="rounded-md bg-muted p-2">
          <Icon className="h-5 w-5 text-foreground" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-1">
          <CardTitle className="text-base">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </CardHeader>
      <CardFooter>
        <Button variant="outline" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      </CardFooter>
    </Card>
  );
}
