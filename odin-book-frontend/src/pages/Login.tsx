import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { loginSchema } from "@shared/schemas/auth";
import useAuth from "../features/auth/context/useAuth";
import useTitle from "../hooks/useTitle";
import AuthShell from "../components/AuthShell";
import { Button } from "../components/ui/Button";
import { PasswordInput } from "../components/ui/PasswordInput";

interface LoginErrors {
  email?: string;
  password?: string;
  general?: string;
}

const DEMO_CREDENTIALS = { email: "demo@example.com", password: "123456789" };

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<LoginErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const { login } = useAuth();
  const loading = submitting;
  useTitle("Sign in");

  // On success the auth route guard sends the user back to where they came from (or /home).
  const submit = async (creds: { email: string; password: string }) => {
    if (submitting) return;
    const parsed = loginSchema.safeParse(creds);
    if (!parsed.success) {
      const fields = parsed.error.flatten().fieldErrors;
      const next: LoginErrors = {
        email: fields.email ? "Enter a valid email address." : undefined,
        password: fields.password?.[0]
          ? creds.password
            ? fields.password[0]
            : "Enter your password."
          : undefined,
      };
      setErrors(next);
      (next.email ? emailRef : passwordRef).current?.focus();
      return;
    }
    setSubmitting(true);
    setErrors({});
    const result = await login(parsed.data);
    if (!result.success) {
      setSubmitting(false);
      setErrors({
        email: result.fieldErrors.email,
        password: result.fieldErrors.password,
        general: result.error,
      });
    }
  };

  return (
    <AuthShell
      title="Sign in to Odin Book"
      subtitle="Welcome back. Pick up where you left off."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link to="/sign-up" className="font-semibold text-accent hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit({ email, password });
        }}
        className="space-y-5"
        noValidate
      >
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-fg">
            Email
          </label>
          <input
            ref={emailRef}
            id="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "email-error" : undefined}
            className="field"
          />
          {errors.email && (
            <p id="email-error" className="mt-1.5 text-sm text-red-400">
              {errors.email}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-fg">
            Password
          </label>
          <PasswordInput
            ref={passwordRef}
            id="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? "password-error" : undefined}
          />
          {errors.password && (
            <p id="password-error" className="mt-1.5 text-sm text-red-400">
              {errors.password}
            </p>
          )}
        </div>
        {errors.general && (
          <p
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-red-300"
          >
            {errors.general}
          </p>
        )}
        <div className="space-y-3 pt-1">
          <Button type="submit" size="lg" block loading={loading} loadingText="Signing in">
            Sign in
          </Button>
          <Button
            variant="secondary"
            size="lg"
            block
            disabled={loading}
            leadingIcon={<Sparkles size={16} aria-hidden="true" />}
            onClick={() => void submit(DEMO_CREDENTIALS)}
          >
            Try the demo account
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
