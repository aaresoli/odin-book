interface LoginValidationResult {
  isValid: boolean;
  errors: { email?: boolean; password?: boolean };
}

export function validateLoginForm(
  email: string,
  password: string,
): LoginValidationResult {
  const errors: LoginValidationResult["errors"] = {};
  if (!email.includes("@")) errors.email = true;
  if (password.length < 6) errors.password = true;
  return { isValid: Object.keys(errors).length === 0, errors };
}
