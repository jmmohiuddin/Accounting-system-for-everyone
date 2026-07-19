import { z } from 'zod';

export const CreateTagSchema = z.object({
  name: z.string().min(1, 'A tag needs a name').max(100),
});
export type CreateTagInput = z.infer<typeof CreateTagSchema>;

export const RenameTagSchema = z.object({
  name: z.string().min(1, 'A tag needs a name').max(100),
});
export type RenameTagInput = z.infer<typeof RenameTagSchema>;

export const AttachTagSchema = z.object({
  tagId: z.string().uuid(),
  entityType: z.string().min(1, 'entityType is required').max(50),
  entityId: z.string().uuid(),
});
export type AttachTagInput = z.infer<typeof AttachTagSchema>;
