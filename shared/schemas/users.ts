import { z } from "zod";

export const updateProfileSchema = z.object({
  username: z.string().min(1).max(30).optional(),
  about: z.string().max(160).optional(),
});

export const reportUserSchema = z.object({
  reason: z.string().min(2).max(280).optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
