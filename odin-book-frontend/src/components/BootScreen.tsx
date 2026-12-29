import { LogoMark } from "./ui/Logo";

/** Full-screen first-load state: the brand mark breathing on the page background. */
const BootScreen = ({ label = "Loading Odin Book…" }: { label?: string }) => (
  <div role="status" className="grid min-h-dvh place-items-center bg-bg">
    <LogoMark size={64} className="animate-mark-pulse" />
    <span className="sr-only">{label}</span>
  </div>
);

export default BootScreen;
