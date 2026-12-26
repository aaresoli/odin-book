import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Media } from "@shared/types";
import { MediaLightbox } from "../components/ui/MediaLightbox";

const media = ["first", "second", "third"].map((alt): Media => ({
  id: alt,
  url: `https://example.com/${alt}.jpg`,
  type: "IMAGE",
  alt,
  width: 800,
  height: 600,
}));

it("starts every opening at the item that was clicked", async () => {
  const user = userEvent.setup();
  const lightbox = (open: boolean, initialIndex: number) => (
    <MediaLightbox open={open} onOpenChange={vi.fn()} media={media} initialIndex={initialIndex} />
  );
  const { rerender } = render(lightbox(false, 0));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  rerender(lightbox(true, 1));
  expect(await screen.findByRole("img", { name: "second" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("img", { name: "third" })).toBeInTheDocument();

  // Same item again: browsing during the last opening must not carry over.
  rerender(lightbox(false, 1));
  rerender(lightbox(true, 1));
  expect(screen.getByRole("img", { name: "second" })).toBeInTheDocument();

  rerender(lightbox(false, 1));
  rerender(lightbox(true, 0));
  expect(screen.getByRole("img", { name: "first" })).toBeInTheDocument();
});
