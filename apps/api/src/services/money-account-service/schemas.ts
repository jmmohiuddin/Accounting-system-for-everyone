import { z } from 'zod';

export const CreateMoneyAccountSchema = z.object({
  type: z.enum(['BANK', 'WALLET', 'CASH']),
  name: z.string().min(1, 'A Money Account needs a name'),
});
export type CreateMoneyAccountInput = z.infer<typeof CreateMoneyAccountSchema>;

/** Metadata-only -- `type` is deliberately not renameable here (see
 * money-account.service.ts's `rename` doc). */
export const RenameMoneyAccountSchema = z.object({
  name: z.string().min(1, 'A Money Account needs a name').max(200),
});
export type RenameMoneyAccountInput = z.infer<typeof RenameMoneyAccountSchema>;
