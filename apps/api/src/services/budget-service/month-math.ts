/** Last instant of the month that starts at `monthStart` (23:59:59.999
 * UTC on the month's last day) -- the inclusive upper bound
 * `BalanceEngine.getAccountMovementForPeriod` needs for "this month's
 * expense activity". Day 0 of the following month is that idiom's usual
 * "last day of this month" trick (see subscription-service/cycle-math.ts's
 * addCycle for the same idiom used for clamping instead of an upper
 * bound). */
export function endOfMonth(monthStart: Date): Date {
  const year = monthStart.getUTCFullYear();
  const month = monthStart.getUTCMonth();
  return new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));
}
