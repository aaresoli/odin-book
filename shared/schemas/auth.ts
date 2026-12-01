import { z } from "zod";

export const handleRegex = /^[a-zA-Z0-9_]{2,15}$/;

/** bcrypt only uses the first 72 bytes of a password; reject longer ones instead of truncating. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;
export const USERNAME_MAX_LENGTH = 30;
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

// Control (Cc) and format (Cf: zero-width, bidi overrides, …) characters.
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;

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
  });

export const usernameSchema = z
  .string()
  .trim()
  .min(1, "Display name is required")
  .max(USERNAME_MAX_LENGTH, `Display name must be ${USERNAME_MAX_LENGTH} characters or fewer`)
  .refine((value) => !CONTROL_OR_FORMAT.test(value), {
    message: "Display name contains invalid characters",
  });

export const handleSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@+/, ""))
  .pipe(
    z
      .string()
      .regex(handleRegex, "Handle can only contain letters, numbers, and underscores (2-15 chars)")
      .refine((value) => !isReservedHandle(value), { message: "This handle is reserved" }),
  );

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required")
    .refine((value) => utf8Length(value) <= PASSWORD_MAX_BYTES, {
      message: `Password must be at most ${PASSWORD_MAX_BYTES} bytes`,
    }),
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
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
