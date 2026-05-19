import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2, Sparkles } from "lucide-react";
import useAuth from "../features/auth/context/useAuth";
import { validateLoginForm } from "../utils/loginValidation";
import useTitle from "../hooks/useTitle";
import AuthShell from "../components/AuthShell";

interface LoginErrors {
  email: boolean;
  password: boolean;
  general?: string;
}

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<LoginErrors>({ email: false, password: false });
  const { loading, login } = useAuth();
  const navigate = useNavigate();
  useTitle("Log in / Odin Book");

  const submit = async (creds: { email: string; password: string }) => {
    const { isValid, errors: validationErrors } = validateLoginForm(
      creds.email,
      creds.password,
    );
    if (!isValid) {
      setErrors({
        email: Boolean(validationErrors.email),
        password: Boolean(validationErrors.password),
      });
      return;
    }
    const result = await login(creds);
    if (result.success) {
      navigate("/home", { replace: true });
    } else {
      setErrors({ email: false, password: false, general: result.error });
    }
  };

  return (
    <AuthShell
      title="Sign in to Odin Book"
      subtitle="Welcome back. Pick up where you left off."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link
            to="/sign-up"
            className="font-semibold text-btn-blue hover:underline"
          >
            Sign up
          </Link>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit({ email, password });
        }}
        className="space-y-4"
        noValidate
      >
        <div>
          <label htmlFor="email" className="text-sm text-gray-secondary">
            Email
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            className={`mt-1 w-full rounded-lg border bg-zinc-900/60 px-4 py-3 text-sm text-white outline-none transition focus:border-btn-blue ${
              errors.email ? "border-red-500" : "border-white/10"
            }`}
          />
          {errors.email && (
            <p className="mt-1 text-xs text-red-400">Invalid email.</p>
          )}
        </div>
        <div>
          <label htmlFor="password" className="text-sm text-gray-secondary">
            Password
          </label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            className={`mt-1 w-full rounded-lg border bg-zinc-900/60 px-4 py-3 text-sm text-white outline-none transition focus:border-btn-blue ${
              errors.password ? "border-red-500" : "border-white/10"
            }`}
          />
          {errors.password && (
            <p className="mt-1 text-xs text-red-400">
              Password must be at least 6 characters.
            </p>
          )}
        </div>
        {errors.general && (
          <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {errors.general}
          </p>
        )}
        <button
          type="submit"
          className="x-btn-primary w-full justify-center py-3 text-base"
          disabled={loading}
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Signing in
            </>
          ) : (
            "Sign in"
          )}
        </button>
        <button
          type="button"
          className="x-btn-secondary w-full justify-center py-3 text-base"
          disabled={loading}
          onClick={() => submit({ email: "demo@example.com", password: "123456789" })}
        >
          <Sparkles size={16} />
          Try the demo account
        </button>
      </form>
    </AuthShell>
  );
}
