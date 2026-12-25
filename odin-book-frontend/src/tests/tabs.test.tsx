import { useState } from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as Tabs from "../components/ui/Tabs";

const Harness = ({ activationMode }: { activationMode?: "automatic" | "manual" }) => {
  const [value, setValue] = useState("a");
  return (
    <>
      <button type="button">Before</button>
      <Tabs.Root value={value} onValueChange={setValue} activationMode={activationMode}>
        <Tabs.List aria-label="Letters">
          {["a", "b", "c"].map((id) => (
            <Tabs.Trigger key={id} value={id}>
              {id.toUpperCase()}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <p>Showing {value}</p>
      </Tabs.Root>
    </>
  );
};

describe("Tabs", () => {
  it("exposes a tablist whose selected tab is the only tab stop", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByRole("tablist", { name: "Letters" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "A" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "B" })).toHaveAttribute("tabindex", "-1");

    await user.click(screen.getByRole("button", { name: "Before" }));
    await user.tab();
    expect(screen.getByRole("tab", { name: "A" })).toHaveFocus();
  });

  it("selects on click", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("tab", { name: "C" }));
    expect(screen.getByText("Showing c")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "C" })).toHaveAttribute("data-state", "active");
  });

  it("automatic: arrows move focus and select, wrapping; Home/End jump", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("tab", { name: "A" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "B" })).toHaveFocus();
    expect(screen.getByText("Showing b")).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "C" })).toHaveFocus();
    expect(screen.getByText("Showing c")).toBeInTheDocument();
    await user.keyboard("{Home}");
    expect(screen.getByText("Showing a")).toBeInTheDocument();
    await user.keyboard("{End}");
    expect(screen.getByText("Showing c")).toBeInTheDocument();
  });

  it("manual: arrows only move focus; Enter or Space selects", async () => {
    const user = userEvent.setup();
    render(<Harness activationMode="manual" />);
    await user.click(screen.getByRole("tab", { name: "A" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "B" })).toHaveFocus();
    expect(screen.getByText("Showing a")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Showing b")).toBeInTheDocument();
    await user.keyboard("{ArrowRight} ");
    expect(screen.getByText("Showing c")).toBeInTheDocument();
  });
});
