import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Modal } from "../components/ui/Modal";
import { formatTitle } from "../hooks/useTitle";
import { formatRelativeShort } from "../components/ui/timeFormat";

const Harness = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open composer
      </button>
      <Modal open={open} onOpenChange={setOpen} title="New post">
        <textarea aria-label="Post content" />
      </Modal>
    </>
  );
};

describe("Modal", () => {
  it("focuses the first field (not Close) and restores focus to the opener", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open composer" });
    await user.click(opener);

    const dialog = await screen.findByRole("dialog", { name: "New post" });
    expect(dialog).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Post content")).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });
});

describe("formatTitle", () => {
  it("appends the app name once", () => {
    expect(formatTitle("Home")).toBe("Home / Odin Book");
    expect(formatTitle("Explore / Odin Book")).toBe("Explore / Odin Book");
    expect(formatTitle("")).toBe("Odin Book");
  });
});

describe("formatRelativeShort", () => {
  it("says 'now' for brand-new timestamps and uses compact units", () => {
    const now = Date.UTC(2026, 11, 1, 12, 0, 0);
    expect(formatRelativeShort(new Date(now - 2_000), now)).toBe("now");
    expect(formatRelativeShort(new Date(now - 42_000), now)).toBe("42s");
    expect(formatRelativeShort(new Date(now - 5 * 60_000), now)).toBe("5m");
    expect(formatRelativeShort(new Date(now - 3 * 3_600_000), now)).toBe("3h");
  });
});
