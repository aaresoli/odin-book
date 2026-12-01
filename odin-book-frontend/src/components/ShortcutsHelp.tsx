import { Fragment } from "react";
import { Modal } from "./ui/Modal";
import { Switch } from "./ui/Switch";
import { SHORTCUTS, useShortcutsPreference } from "../hooks/useKeyboardShortcuts";

interface ShortcutsHelpProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const Key = ({ children }: { children: string }) => (
  <kbd className="inline-grid h-7 min-w-7 place-items-center rounded-md border border-border-strong bg-white/[0.06] px-2 font-sans text-xs font-semibold text-fg shadow-[inset_0_-1px_0_rgba(255,255,255,0.08)]">
    {children}
  </kbd>
);

const ShortcutsHelp = ({ open, onOpenChange }: ShortcutsHelpProps) => {
  const [enabled, setEnabled] = useShortcutsPreference();

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      description="Single-key shortcuts work anywhere outside a text field."
      maxWidth="sm:max-w-md"
    >
      <Switch
        className="mt-5 rounded-xl border border-border p-3"
        checked={enabled}
        onCheckedChange={setEnabled}
        label="Use keyboard shortcuts"
        description="Turn off if you use speech input or a screen reader."
      />
      <dl
        className={`mt-4 divide-y divide-border ${enabled ? "" : "opacity-50"}`}
        aria-label="Shortcut list"
      >
        {SHORTCUTS.map(({ keys, description }) => (
          <div key={keys.join("+")} className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[15px] text-fg">{description}</dt>
            <dd className="flex items-center gap-1.5 text-xs text-muted">
              {keys.map((key, index) => (
                <Fragment key={key}>
                  {index > 0 && <span>then</span>}
                  <Key>{key}</Key>
                </Fragment>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
};

export default ShortcutsHelp;
