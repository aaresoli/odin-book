import { useRef, useState } from "react";
import { Link } from "react-router-dom";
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
  password: "At least 8 characters.",
};

export default function SignUp() {
  const [formData, setFormData] = useState<FormState>({
    username: "",
    email: "",
    password: "",
    handler: "",
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const refs = {
    handler: useRef<HTMLInputElement>(null),
    username: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
  };
  const { register, loading, login } = useAuth();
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

  const validateForm = (): boolean => {
    const next: FormErrors = {};
    if (!formData.username.trim()) next.username = "Enter a display name.";
    if (!formData.handler.trim()) next.handler = "Choose a handle.";
    else if (!/^[a-zA-Z0-9_]{2,15}$/.test(formData.handler)) {
      next.handler = "Use 2–15 letters, numbers or underscores.";
    }
    if (!formData.email.includes("@")) next.email = "Enter a valid email address.";
    if (formData.password.length < 8) next.password = "Use at least 8 characters.";
    setErrors(next);
    const firstInvalid = FIELD_ORDER.find((field) => next[field]);
    if (firstInvalid) refs[firstInvalid].current?.focus();
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateForm()) return;
    const { success, error } = await register(formData);
    if (success) {
      await login({ email: formData.email, password: formData.password });
    } else {
      setErrors((prev) => ({ ...prev, general: error }));
    }
  };

  /** Props wiring a field to its hint and error text. */
  const describe = (field: FieldName) => {
    const ids = [
      errors[field] ? `${field}-error` : null,
      HINTS[field] ? `${field}-hint` : null,
    ].filter(Boolean);
    return {
      "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": ids.length ? ids.join(" ") : undefined,
    };
  };

  const feedback = (field: FieldName) => (
    <>
      {errors[field] && (
        <p id={`${field}-error`} className="mt-1.5 text-sm text-red-400">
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
          <Link to="/login" className="font-semibold text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-5" onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-3">
          <div>
            <label htmlFor="handler" className={labelClass}>
              Handle
            </label>
            <div
              className={cn(
                "flex rounded-lg border bg-white/[0.04] transition-colors",
                errors.handler ? "border-danger" : "border-border-strong focus-within:border-accent",
              )}
            >
              <span aria-hidden="true" className="flex items-center pl-3 text-muted">
                @
              </span>
              <input
                ref={refs.handler}
                id="handler"
                name="handler"
                value={formData.handler}
                onChange={handleChange}
                placeholder="bloo_tao"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                className="w-full min-w-0 bg-transparent py-3 pl-1 pr-3 text-sm text-fg outline-none placeholder:text-muted"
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
              ref={refs.username}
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
            ref={refs.email}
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
            ref={refs.password}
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
            className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-red-300"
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
