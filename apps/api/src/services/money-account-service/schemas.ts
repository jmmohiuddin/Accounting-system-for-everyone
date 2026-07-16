import { z } from 'zod';

export const CreateMoneyAccountSchema = z.object({
  type: z.enum(['BANK', 'WALLET', 'CASH']),
  name: z.string().min(1, 'A Money Account needs a name'),
});
export type CreateMoneyAccountInput = z.infer<typeof CreateMoneyAccountSchema>;
