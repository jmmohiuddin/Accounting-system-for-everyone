import { useState, type FormEvent } from 'react';
import type { RecurringCycle } from '@nfos/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { AccountSelect } from '@/components/journal/account-select.js';
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { FounderSelect } from '@/components/journal/founder-select.js';
import { VendorSelect } from '@/components/journal/vendor-select.js';
import { useCreateSubscription } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

const CYCLES: { value: RecurringCycle; label: string }[] = [
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'QUARTERLY', label: 'Quarterly' },
  { value: 'YEARLY', label: 'Yearly' },
];

export interface CreateSubscriptionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Registration only — never posts a journal entry (founder decision
 * 2026-07-30). The first ledger write happens on the subscription's first
 * "Mark as Renewed". Vendor is always optional. */
export function CreateSubscriptionDialog({ open, onOpenChange }: CreateSubscriptionDialogProps) {
  const [name, setName] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [categoryAccountCode, setCategoryAccountCode] = useState('');
  const [amount, setAmount] = useState('');
  const [cycle, setCycle] = useState<RecurringCycle>('MONTHLY');
  const [nextRenewalDate, setNextRenewalDate] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [owningFounderId, setOwningFounderId] = useState('');
  const mutation = useCreateSubscription();
  const notify = useNotify();

  function reset() {
    setName('');
    setVendorId('');
    setCategoryAccountCode('');
    setAmount('');
    setCycle('MONTHLY');
    setNextRenewalDate('');
    setMoneyAccountId('');
    setOwningFounderId('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        name,
        vendorId: vendorId || null,
        categoryAccountCode,
        amount,
        cycle,
        nextRenewalDate,
        moneyAccountId,
        owningFounderId,
      },
      {
        onSuccess: (subscription) => {
          notify.notifySuccess('Subscription registered', `"${subscription.name}" is now tracked.`);
          reset();
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Register a Subscription</DialogTitle>
            <DialogDescription>
              Metadata only — nothing posts to the ledger until the first Mark as Renewed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-sub-name">Name</Label>
              <Input
                id="new-sub-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. GitHub"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-sub-vendor">Vendor</Label>
              <VendorSelect id="new-sub-vendor" value={vendorId} onChange={setVendorId} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-sub-category">Expense category</Label>
              <AccountSelect
                id="new-sub-category"
                type="EXPENSE"
                value={categoryAccountCode}
                onChange={setCategoryAccountCode}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="new-sub-amount">Amount</Label>
                <Input
                  id="new-sub-amount"
                  inputMode="decimal"
                  pattern={AMOUNT_PATTERN}
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-sub-cycle">Cycle</Label>
                <Select
                  id="new-sub-cycle"
                  value={cycle}
                  onChange={(e) => setCycle(e.target.value as RecurringCycle)}
                >
                  {CYCLES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-sub-next-renewal">Next renewal date</Label>
              <Input
                id="new-sub-next-renewal"
                type="date"
                value={nextRenewalDate}
                onChange={(e) => setNextRenewalDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-sub-money-account">Paid from</Label>
              <MoneyAccountSelect
                id="new-sub-money-account"
                value={moneyAccountId}
                onChange={setMoneyAccountId}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-sub-owner">Owning founder</Label>
              <FounderSelect
                id="new-sub-owner"
                value={owningFounderId}
                onChange={setOwningFounderId}
                required
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't register this subscription</AlertTitle>
                <AlertDescription>
                  {mutation.error instanceof ApiError
                    ? mutation.error.message
                    : 'Something went wrong.'}
                </AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Registering…' : 'Register Subscription'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
