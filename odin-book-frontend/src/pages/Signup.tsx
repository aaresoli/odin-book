import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import useAuth from "../features/auth/context/useAuth";
import useTitle from "../hooks/useTitle";
import AuthShell from "../components/AuthShell";

interface FormState {
  username: string;
  email: string;
  password: string;
  handler: string;
}

type FormErrors = Partial<Record<keyof FormState | "general", string>>;

export default function SignUp() {
  const [formData, setFormData] = useState<FormState>({
    username: "",
    email: "",
    password: "",
    handler: "",
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const { register, loading, login } = useAuth();
  useTitle("Join Odin Book");

  const handleChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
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
    if (!formData.username.trim()) next.username = "Username is required";
    if (!formData.handler.trim()) next.handler = "Handler is required";
    if (!/^[a-zA-Z0-9_]{2,15}$/.test(formData.handler)) {
      next.handler =
        "Handler should be 2-15 chars, letters/numbers/underscore only";
    }
    if (!formData.email.includes("@")) next.email = "Invalid email address";
    if (formData.password.length < 8) next.password = "Password must be at least 8 characters";
    setErrors(next);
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

  return (
    <AuthShell
      title="Join Odin Book"
      subtitle="Pick your handle. Find your people."
      footer={
        <>
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-semibold text-btn-blue hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="handler" className="text-sm text-gray-secondary">
              Handle
            </label>
            <div
              className={`mt-1 flex rounded-lg border bg-zinc-900/60 transition focus-within:border-btn-blue ${
                errors.handler ? "border-red-500" : "border-white/10"
              }`}
            >
              <span className="flex items-center px-3 text-gray-secondary">@</span>
              <input
                id="handler"
                name="handler"
                value={formData.handler}
                onChange={handleChange}
                placeholder="bloo_tao"
                autoComplete="username"
                className="w-full bg-transparent py-3 pr-3 text-sm text-white outline-none"
              />
            </div>
            {errors.handler && (
              <p className="mt-1 text-xs text-red-400">{errors.handler}</p>
            )}
          </div>
          <div>
            <label htmlFor="username" className="text-sm text-gray-secondary">
              Display name
            </label>
            <input
              id="username"
              name="username"
              value={formData.username}
              onChange={handleChange}
              placeholder="Bloo Tao"
              autoComplete="name"
              className={`mt-1 w-full rounded-lg border bg-zinc-900/60 px-3 py-3 text-sm text-white outline-none transition focus:border-btn-blue ${
                errors.username ? "border-red-500" : "border-white/10"
              }`}
            />
            {errors.username && (
              <p className="mt-1 text-xs text-red-400">{errors.username}</p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="email" className="text-sm text-gray-secondary">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            value={formData.email}
            onChange={handleChange}
            placeholder="bloo@tao.com"
            autoComplete="email"
            className={`mt-1 w-full rounded-lg border bg-zinc-900/60 px-3 py-3 text-sm text-white outline-none transition focus:border-btn-blue ${
              errors.email ? "border-red-500" : "border-white/10"
            }`}
          />
          {errors.email && (
            <p className="mt-1 text-xs text-red-400">{errors.email}</p>
          )}
        </div>

        <div>
          <label htmlFor="password" className="text-sm text-gray-secondary">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            value={formData.password}
            onChange={handleChange}
            placeholder="At least 8 characters"
            autoComplete="new-password"
            className={`mt-1 w-full rounded-lg border bg-zinc-900/60 px-3 py-3 text-sm text-white outline-none transition focus:border-btn-blue ${
              errors.password ? "border-red-500" : "border-white/10"
            }`}
          />
          {errors.password && (
            <p className="mt-1 text-xs text-red-400">{errors.password}</p>
          )}
        </div>

        {errors.general && (
          <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {errors.general}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="x-btn-primary w-full justify-center py-3 text-base"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Creating account
            </>
          ) : (
            "Create account"
          )}
        </button>
      </form>
    </AuthShell>
  );
}
