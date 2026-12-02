import { useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, Info, KeyRound, LogOut, VolumeX } from "lucide-react";
import { changePasswordSchema, PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from "@shared/schemas/auth";
import useAuth from "../features/auth/context/useAuth";
import { changePasswordRequest, logoutAllRequest } from "../features/auth/api/authApi";
import { getErrorMessage, getFieldErrors, isApiError } from "../shared/api/ApiError";
import { useShortcutsPreference } from "../hooks/useKeyboardShortcuts";
import useTitle from "../hooks/useTitle";
import { Button } from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PasswordInput } from "../components/ui/PasswordInput";
import { Switch } from "../components/ui/Switch";
import { formatHandle } from "../utils/formatJoinDate";

type PasswordField = "currentPassword" | "newPassword" | "confirmPassword";
type PasswordErrors = Partial<Record<PasswordField | "general", string>>;

const FIELD_ORDER: PasswordField[] = ["currentPassword", "newPassword", "confirmPassword"];

const sectionClass = "border-b border-border px-4 py-5";
const sectionTitleClass = "flex items-center gap-2 text-[17px] font-bold text-fg";
const labelClass = "mb-1.5 block text-sm font-medium text-fg";

const DemoNotice = () => (
  <p className="mt-3 flex items-start gap-2 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-muted">
    <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
    The demo account is shared, so its password and sessions can&apos;t be changed. Create your own
    account to use these settings.
  </p>
);

const ChangePasswordSection = ({ disabled }: { disabled: boolean }) => {
  const { replaceToken } = useAuth();
  const [values, setValues] = useState<Record<PasswordField, string>>({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [errors, setErrors] = useState<PasswordErrors>({});
  const refs = {
    currentPassword: useRef<HTMLInputElement>(null),
    newPassword: useRef<HTMLInputElement>(null),
    confirmPassword: useRef<HTMLInputElement>(null),
  };

  const mutation = useMutation({
    mutationFn: changePasswordRequest,
    onSuccess: ({ token }) => {
      replaceToken(token);
      setValues({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setErrors({});
      toast.success("Password changed", { description: "You've been signed out on your other devices." });
    },
    onError: (error) => {
      const next: PasswordErrors = { ...getFieldErrors(error) };
      if (isApiError(error) && error.code === "invalid_password") next.currentPassword = error.message;
      if (!FIELD_ORDER.some((field) => next[field])) next.general = getErrorMessage(error);
      setErrors(next);
      const first = FIELD_ORDER.find((field) => next[field]);
      if (first) refs[first].current?.focus();
    },
  });

  const onChange = (field: PasswordField) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setValues((prev) => ({ ...prev, [field]: event.target.value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mutation.isPending) return;
    const parsed = changePasswordSchema.safeParse({
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
    });
    const next: PasswordErrors = {};
    if (!parsed.success) {
      const fields = parsed.error.flatten().fieldErrors;
      if (fields.currentPassword?.[0]) next.currentPassword = fields.currentPassword[0];
      if (fields.newPassword?.[0]) next.newPassword = fields.newPassword[0];
    }
    if (values.confirmPassword !== values.newPassword) next.confirmPassword = "Passwords don't match.";
    if (Object.keys(next).length > 0 || !parsed.success) {
      setErrors(next);
      const first = FIELD_ORDER.find((field) => next[field]);
      if (first) refs[first].current?.focus();
      return;
    }
    mutation.mutate(parsed.data);
  };

  const describe = (field: PasswordField, hintId?: string) => {
    const ids = [errors[field] ? `${field}-error` : null, hintId ?? null].filter(Boolean);
    return {
      "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": ids.length ? ids.join(" ") : undefined,
    };
  };

  const fieldError = (field: PasswordField) =>
    errors[field] ? (
      <p id={`${field}-error`} className="mt-1.5 text-sm text-red-400">
        {errors[field]}
      </p>
    ) : null;

  return (
    <section aria-labelledby="settings-password" className={sectionClass}>
      <h2 id="settings-password" className={sectionTitleClass}>
        <KeyRound size={18} aria-hidden="true" /> Change password
      </h2>
      <p className="mt-1 text-sm text-muted">Changing your password signs you out everywhere else.</p>
      {disabled && <DemoNotice />}
      <form onSubmit={onSubmit} noValidate className="mt-4">
        <fieldset disabled={disabled || mutation.isPending} className="space-y-4 disabled:opacity-60">
          <div>
            <label htmlFor="currentPassword" className={labelClass}>
              Current password
            </label>
            <PasswordInput
              ref={refs.currentPassword}
              id="currentPassword"
              name="currentPassword"
              autoComplete="current-password"
              value={values.currentPassword}
              onChange={onChange("currentPassword")}
              {...describe("currentPassword")}
            />
            {fieldError("currentPassword")}
          </div>
          <div>
            <label htmlFor="newPassword" className={labelClass}>
              New password
            </label>
            <PasswordInput
              ref={refs.newPassword}
              id="newPassword"
              name="newPassword"
              autoComplete="new-password"
              value={values.newPassword}
              onChange={onChange("newPassword")}
              {...describe("newPassword", "newPassword-hint")}
            />
            {fieldError("newPassword")}
            <p id="newPassword-hint" className="mt-1.5 text-sm text-muted">
              At least {PASSWORD_MIN_LENGTH} characters (max {PASSWORD_MAX_BYTES} bytes).
            </p>
          </div>
          <div>
            <label htmlFor="confirmPassword" className={labelClass}>
              Confirm new password
            </label>
            <PasswordInput
              ref={refs.confirmPassword}
              id="confirmPassword"
              name="confirmPassword"
              autoComplete="new-password"
              value={values.confirmPassword}
              onChange={onChange("confirmPassword")}
              {...describe("confirmPassword")}
            />
            {fieldError("confirmPassword")}
          </div>
          {errors.general && (
            <p
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-red-300"
            >
              {errors.general}
            </p>
          )}
          <Button type="submit" loading={mutation.isPending} loadingText="Saving">
            Change password
          </Button>
        </fieldset>
      </form>
    </section>
  );
};

const SessionsSection = ({ disabled }: { disabled: boolean }) => {
  const { logout } = useAuth();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: logoutAllRequest,
    onSuccess: () => {
      setConfirmOpen(false);
      logout();
      toast.success("Signed out everywhere", { description: "Sign in again to continue." });
    },
    onError: (error) => {
      toast.error("Couldn't sign out everywhere", { description: getErrorMessage(error) });
    },
  });

  return (
    <section aria-labelledby="settings-sessions" className={sectionClass}>
      <h2 id="settings-sessions" className={sectionTitleClass}>
        <LogOut size={18} aria-hidden="true" /> Sessions
      </h2>
      <p className="mt-1 text-sm text-muted">
        Sign out of Odin Book on every browser and device, including this one.
      </p>
      {disabled && <DemoNotice />}
      <Button
        variant="danger"
        className="mt-4"
        disabled={disabled}
        onClick={() => setConfirmOpen(true)}
      >
        Log out everywhere
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!mutation.isPending) setConfirmOpen(open);
        }}
        title="Log out everywhere?"
        description="You'll be signed out on every device, including this one."
        confirmLabel="Log out everywhere"
        tone="danger"
        loading={mutation.isPending}
        onConfirm={() => mutation.mutate()}
      />
    </section>
  );
};

const PreferencesSection = () => {
  const [shortcutsEnabled, setShortcutsEnabled] = useShortcutsPreference();
  return (
    <section aria-labelledby="settings-preferences" className={sectionClass}>
      <h2 id="settings-preferences" className={sectionTitleClass}>
        Accessibility and display
      </h2>
      <Switch
        className="mt-4"
        checked={shortcutsEnabled}
        onCheckedChange={setShortcutsEnabled}
        label="Keyboard shortcuts"
        description="Single-key shortcuts such as n (new post) and g h (go home). Press ? to see them all."
      />
    </section>
  );
};

/** Muted/blocked account lists are filled in by wave 3 (`GET /api/user/me/muted|blocked`). */
const SafetySection = () => (
  <section aria-labelledby="settings-safety" className={sectionClass}>
    <h2 id="settings-safety" className={sectionTitleClass}>
      Privacy and safety
    </h2>
    <div id="settings-muted" className="mt-4">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-fg">
        <VolumeX size={16} aria-hidden="true" /> Muted accounts
      </h3>
      <p className="mt-1 text-sm text-muted">
        You won&apos;t see posts or notifications from muted accounts. Mute or unmute someone from the
        ⋯ menu on their profile.
      </p>
    </div>
    <div id="settings-blocked" className="mt-4">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-fg">
        <Ban size={16} aria-hidden="true" /> Blocked accounts
      </h3>
      <p className="mt-1 text-sm text-muted">
        Blocked accounts can&apos;t follow you, message you or see your posts. Block or unblock someone
        from the ⋯ menu on their profile.
      </p>
    </div>
  </section>
);

export default function Settings() {
  const { user } = useAuth();
  useTitle("Settings");
  const isDemo = Boolean(user?.isDemo);

  return (
    <div>
      <header className="sticky top-0 z-10 border-b border-border bg-black/80 px-4 py-3 backdrop-blur">
        <h1 className="text-[21px] font-bold leading-tight text-fg">Settings</h1>
        {user && <p className="text-[13px] leading-tight text-muted">{formatHandle(user.handler)}</p>}
      </header>
      <section aria-labelledby="settings-account" className={sectionClass}>
        <h2 id="settings-account" className={sectionTitleClass}>
          Your account
        </h2>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-[15px]">
          <dt className="text-muted">Email</dt>
          <dd className="min-w-0 truncate text-fg">{user?.email}</dd>
          <dt className="text-muted">Handle</dt>
          <dd className="min-w-0 truncate text-fg">{user ? formatHandle(user.handler) : null}</dd>
        </dl>
      </section>
      <ChangePasswordSection disabled={isDemo} />
      <SessionsSection disabled={isDemo} />
      <PreferencesSection />
      <SafetySection />
    </div>
  );
}
