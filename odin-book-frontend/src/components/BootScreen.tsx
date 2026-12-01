import { LogoMark } from "./ui/Logo";

/** Full-screen first-load state: the brand mark breathing on black. */
const BootScreen = ({ label = "Loading Odin Book…" }: { label?: string }) => (
  <div role="status" className="grid min-h-[100dvh] place-items-center bg-black">
    <LogoMark size={64} className="animate-mark-pulse" />
    <span className="sr-only">{label}</span>
  </div>
);

export default BootScreen;
