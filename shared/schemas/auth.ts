import { z } from "zod";

export const handleRegex = /^[a-zA-Z0-9_]{2,15}$/;

export const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export const registerSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  username: z
    .string()
    .min(1, "Display name is required")
    .max(30, "Display name must be 30 characters or fewer"),
  handler: z
    .string()
    .transform((value) => value.replace(/^@+/, ""))
    .pipe(
      z
        .string()
        .regex(
          handleRegex,
          "Handle can only contain letters, numbers, and underscores (2-15 chars)",
        ),
    ),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
