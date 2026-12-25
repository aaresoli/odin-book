import { loginSchema } from "@shared/schemas/auth";

export interface LoginValidationResult {
  isValid: boolean;
  errors: { email?: string; password?: string };
}

export function validateLoginForm(
  email: string,
  password: string,
): LoginValidationResult {
  const result = loginSchema.safeParse({ email, password });
  const errors: LoginValidationResult["errors"] = {};

  if (!result.success) {
    result.error.issues.forEach((issue) => {
      const field = issue.path[0];
      if ((field === "email" || field === "password") && !errors[field]) {
        errors[field] = issue.message;
      }
    });
  }

  return { isValid: result.success, errors };
}
