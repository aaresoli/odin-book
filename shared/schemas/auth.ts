import { z } from "zod";
// Display-name rules are defined once (users.ts) and shared by register + profile edit.
import { usernameSchema } from "./users.js";

export const handleRegex = /^[a-zA-Z0-9_]{2,15}$/;

/** bcrypt only uses the first 72 bytes of a password; reject longer ones instead of truncating. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;
export const EMAIL_MAX_LENGTH = 254;

/**
 * Handles that collide with app routes or could impersonate staff. Compared case-insensitively.
 * `/:handle` shares the URL space with the SPA's routes.
 */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  "about",
  "admin",
  "administrator",
  "api",
  "app",
  "auth",
  "bookmarks",
  "compose",
  "demo",
  "explore",
  "help",
  "home",
  "i",
  "login",
  "logout",
  "me",
  "messages",
  "mod",
  "moderator",
  "notifications",
  "null",
  "odin",
  "odinbook",
  "odin_book",
  "official",
  "post",
  "posts",
  "privacy",
  "profile",
  "register",
  "root",
  "search",
  "security",
  "settings",
  "signin",
  "signup",
  "staff",
  "status",
  "support",
  "system",
  "tag",
  "terms",
  "undefined",
  "user",
  "users",
]);

export const isReservedHandle = (handle: string): boolean => RESERVED_HANDLES.has(handle.toLowerCase());

const utf8Length = (value: string): number => new TextEncoder().encode(value).length;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(EMAIL_MAX_LENGTH, "Email is too long")
  .email("Enter a valid email address");

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .refine((value) => utf8Length(value) <= PASSWORD_MAX_BYTES, {
    message: `Password must be at most ${PASSWORD_MAX_BYTES} bytes`,
  })
  .meta({ description: `At most ${PASSWORD_MAX_BYTES} bytes in UTF-8 (bcrypt ignores the rest).` });

export const handleSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@+/, ""))
  .pipe(
    z
      .string()
      .regex(handleRegex, "Handle can only contain letters, numbers, and underscores (2-15 chars)")
      .refine((value) => !isReservedHandle(value), { message: "This handle is reserved" }),
  )
  .meta({
    description: `Matches ${handleRegex.source} once a leading "@" is removed; reserved words are refused. Unique, ignoring case.`,
  });

/**
 * Sign-in accepts any password up to a DoS guard: accounts created before the 72-byte cap may have
 * longer passwords, which bcrypt compares exactly as it hashed them (first 72 bytes) — R1-04.
 * The 72-byte limit applies to new passwords only (register, password change).
 */
export const LOGIN_PASSWORD_MAX_LENGTH = 1024;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(LOGIN_PASSWORD_MAX_LENGTH, "Password is too long"),
});

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  username: usernameSchema,
  handler: handleSchema,
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: passwordSchema,
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    message: "New password must be different from the current one",
    path: ["newPassword"],
  })
  .meta({ description: "`newPassword` must differ from `currentPassword`." });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
