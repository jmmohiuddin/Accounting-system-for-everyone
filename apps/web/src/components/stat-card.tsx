import { Minus, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/**
 * A single dashboard metric (Architecture §28.1 widgets — e.g. "Financial
 * Health", "Runway", "Client Due"). Purely presentational: it renders
 * whatever numbers it's given and has no idea where they came from. Phase
 * 1+ screens wire real data into this; this component never fetches
 * anything itself.
 */
export interface StatCardProps {
  label: string;
  value: string;
  icon?: LucideIcon;
  trend?: {
    direction: 'up' | 'down' | 'flat';
    label: string;
    /** Whether an "up" trend is good news for this particular metric — an
     * expense going up is bad even though the arrow points the same way a
     * revenue increase would. The component never assumes. */
    isPositive?: boolean;
  };
}

export function StatCard({ label, value, icon: Icon, trend }: StatCardProps) {
  const TrendIcon =
    trend?.direction === 'up' ? TrendingUp : trend?.direction === 'down' ? TrendingDown : Minus;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        {Icon && <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        {trend && (
          <p
            className={cn(
              'mt-1 flex items-center gap-1 text-xs',
              trend.isPositive === undefined
                ? 'text-muted-foreground'
                : trend.isPositive
                  ? 'text-emerald-600 dark:text-emerald-500'
                  : 'text-destructive',
            )}
          >
            <TrendIcon className="h-3 w-3" aria-hidden="true" />
            {trend.label}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
