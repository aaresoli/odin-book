import { describe, expect, it, vi } from "vitest";

describe("lazy toast", () => {
  it("queues toasts until the Toaster is attached, then calls sonner directly", async () => {
    vi.resetModules();
    const { toast, attachToaster, onToastQueued } = await import("@/shared/lib/toast");
    const wake = vi.fn();
    onToastQueued(wake);

    toast.dismiss("id-1");
    expect(wake).not.toHaveBeenCalled();

    toast("Plain");
    toast.success("Saved", { description: "All good" });
    toast.dismiss("id-1");
    expect(wake).toHaveBeenCalledTimes(3);

    const sonner = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() });
    attachToaster(sonner as never);
    expect(sonner).toHaveBeenCalledWith("Plain", undefined);
    expect(sonner.success).toHaveBeenCalledWith("Saved", { description: "All good" });
    expect(sonner.dismiss).toHaveBeenCalledWith("id-1");

    toast.error("Oops");
    expect(sonner.error).toHaveBeenCalledWith("Oops", undefined);
    expect(wake).toHaveBeenCalledTimes(3);
  });
});
