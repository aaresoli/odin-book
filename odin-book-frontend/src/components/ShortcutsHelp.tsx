import { Modal } from "./ui/Modal";

const SHORTCUTS: Array<{ keys: string; description: string }> = [
  { keys: "n", description: "New post" },
  { keys: "?", description: "Show / hide this help" },
  { keys: "Esc", description: "Close dialogs and menus" },
  { keys: "g h", description: "Go to Home" },
  { keys: "g e", description: "Go to Explore" },
  { keys: "g n", description: "Go to Notifications" },
  { keys: "g m", description: "Go to Messages" },
  { keys: "g b", description: "Go to Bookmarks" },
  { keys: "g p", description: "Go to your profile" },
];

interface ShortcutsHelpProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ShortcutsHelp = ({ open, onOpenChange }: ShortcutsHelpProps) => (
  <Modal
    open={open}
    onOpenChange={onOpenChange}
    title="Keyboard shortcuts"
    description="Move around faster without touching the mouse."
    maxWidth="max-w-md"
  >
    <ul className="mt-4 divide-y divide-white/5">
      {SHORTCUTS.map(({ keys, description }) => (
        <li
          key={keys}
          className="flex items-center justify-between gap-4 py-2 text-sm"
        >
          <span className="text-gray-secondary">{description}</span>
          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-1 font-mono text-xs uppercase tracking-wide text-white">
            {keys}
          </span>
        </li>
      ))}
    </ul>
  </Modal>
);

export default ShortcutsHelp;
