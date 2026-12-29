import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH, registerSchema } from "@shared/schemas/auth";
import useAuth from "../features/auth/context/useAuth";
import useTitle from "../hooks/useTitle";
import AuthShell from "../components/AuthShell";
import { Button } from "../components/ui/Button";
import { PasswordInput } from "../components/ui/PasswordInput";
import { cn } from "../shared/lib/cn";

interface FormState {
  username: string;
  email: string;
  password: string;
  handler: string;
}

type FieldName = keyof FormState;
type FormErrors = Partial<Record<FieldName | "general", string>>;

const FIELD_ORDER: FieldName[] = ["handler", "username", "email", "password"];

const HINTS: Partial<Record<FieldName, string>> = {
  handler: "2–15 letters, numbers or underscores.",
  password: `At least ${PASSWORD_MIN_LENGTH} characters (max ${PASSWORD_MAX_BYTES} bytes).`,
};

export default function SignUp() {
  const [formData, setFormData] = useState<FormState>({
    username: "",
    email: "",
    password: "",
    handler: "",
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const handlerRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const { register } = useAuth();
  const loading = submitting;
  useTitle("Create your account");

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormData((prev) => ({
      ...prev,
      [name]: name === "handler" ? value.replace(/^@+/, "") : value,
    }));
    if (errors[name as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [name]: undefined }));
    }
  };

  const focusFirstInvalid = (next: FormErrors) => {
    const inputs = { handler: handlerRef, username: usernameRef, email: emailRef, password: passwordRef };
    const firstInvalid = FIELD_ORDER.find((field) => next[field]);
    if (firstInvalid) inputs[firstInvalid].current?.focus();
  };

  /** Validates with the shared `registerSchema` (same rules as the API, incl. reserved handles). */
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const parsed = registerSchema.safeParse(formData);
    if (!parsed.success) {
      const fields = parsed.error.flatten().fieldErrors;
      const next: FormErrors = {};
      for (const field of FIELD_ORDER) {
        const message = fields[field]?.[0];
        if (message) next[field] = message;
      }
      if (!formData.username.trim()) next.username = "Enter a display name.";
      if (!formData.handler.trim()) next.handler = "Choose a handle.";
      setErrors(next);
      focusFirstInvalid(next);
      return;
    }
    setSubmitting(true);
    setErrors({});
    // Registration returns a token: the user is signed in and the route guard moves on.
    const result = await register(parsed.data);
    if (!result.success) {
      setSubmitting(false);
      const next: FormErrors = { ...result.fieldErrors };
      const hasFieldError = FIELD_ORDER.some((field) => next[field]);
      if (!hasFieldError) next.general = result.error;
      setErrors(next);
      focusFirstInvalid(next);
    }
  };

  /** Props wiring a field to its hint and error text. */
  const describe = (field: FieldName) => {
    const ids = [errors[field] ? `${field}-error` : null, HINTS[field] ? `${field}-hint` : null].filter(Boolean);
    return {
      "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": ids.length ? ids.join(" ") : undefined,
    };
  };

  const feedback = (field: FieldName) => (
    <>
      {errors[field] && (
        <p id={`${field}-error`} className="mt-1.5 text-sm text-danger-ink">
          {errors[field]}
        </p>
      )}
      {HINTS[field] && !errors[field] && (
        <p id={`${field}-hint`} className="mt-1.5 text-sm text-muted">
          {HINTS[field]}
        </p>
      )}
    </>
  );

  const labelClass = "mb-1.5 block text-sm font-medium text-fg";

  return (
    <AuthShell
      title="Create your account"
      subtitle="Pick a handle. Find your people."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-accent-ink hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-5" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-3">
          <div>
            <label htmlFor="handler" className={labelClass}>
              Handle
            </label>
            <div
              className={cn(
                "flex rounded-lg border bg-tint/4 transition-colors",
                errors.handler ? "border-danger" : "border-border-strong focus-within:border-accent-ink",
              )}
            >
              <span aria-hidden="true" className="flex items-center pl-3 text-muted">
                @
              </span>
              <input
                ref={handlerRef}
                id="handler"
                name="handler"
                value={formData.handler}
                onChange={handleChange}
                placeholder="bloo_tao"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                className="w-full min-w-0 bg-transparent py-3 pl-1 pr-3 text-sm text-fg outline-hidden placeholder:text-muted"
                {...describe("handler")}
              />
            </div>
            {feedback("handler")}
          </div>
          <div>
            <label htmlFor="username" className={labelClass}>
              Display name
            </label>
            <input
              ref={usernameRef}
              id="username"
              name="username"
              value={formData.username}
              onChange={handleChange}
              placeholder="Bloo Tao"
              autoComplete="name"
              className="field"
              {...describe("username")}
            />
            {feedback("username")}
          </div>
        </div>

        <div>
          <label htmlFor="email" className={labelClass}>
            Email
          </label>
          <input
            ref={emailRef}
            id="email"
            name="email"
            type="email"
            inputMode="email"
            value={formData.email}
            onChange={handleChange}
            placeholder="bloo@tao.com"
            autoComplete="email"
            className="field"
            {...describe("email")}
          />
          {feedback("email")}
        </div>

        <div>
          <label htmlFor="password" className={labelClass}>
            Password
          </label>
          <PasswordInput
            ref={passwordRef}
            id="password"
            name="password"
            value={formData.password}
            onChange={handleChange}
            autoComplete="new-password"
            {...describe("password")}
          />
          {feedback("password")}
        </div>

        {errors.general && (
          <p
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger-ink-soft"
          >
            {errors.general}
          </p>
        )}

        <Button type="submit" size="lg" block loading={loading} loadingText="Creating account">
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
