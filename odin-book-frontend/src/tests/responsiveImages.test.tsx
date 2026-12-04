import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import PostMedia from "../features/posts/components/PostMedia";
import { avatarSources, imageSources } from "../shared/lib/imageSources";

const unsplash = "https://images.unsplash.com/photo-1558655146-9f40138edfeb?w=1200&h=800&fit=crop&auto=format&q=80";
const cloudinary = "https://res.cloudinary.com/odin-book/image/upload/odin-book/u/avatar/a";
const gif = "https://media.giphy.com/media/example/giphy.gif";

describe("responsive media delivery", () => {
  it("resizes Unsplash seed images while keeping the original crop and avoiding upscaling", () => {
    const scaled = unsplash.replace("w=1200&h=800", "w=480&h=320");
    expect(imageSources(unsplash, [480, 1200, 1600], "100vw")).toEqual({
      sizes: "100vw",
      srcSet: `${scaled} 480w, ${unsplash} 1200w`,
      src: unsplash,
    });
  });

  it("shares Cloudinary thumbnail URLs across small avatar sizes", () => {
    const variant = (width: number) => cloudinary.replace("/upload/", `/upload/f_auto,q_auto,c_limit,w_${width}/`);
    const first = avatarSources(cloudinary, 30);
    expect(first).toEqual({ sizes: "30px", srcSet: `${variant(48)} 48w, ${variant(96)} 96w`, src: variant(96) });
    expect(avatarSources(cloudinary, 44).srcSet).toBe(first.srcSet);
  });

  it.each([
    gif,
    "blob:https://app.example/avatar",
    unsplash.replace("images.unsplash.com", "images.unsplash.com.example.net"),
    unsplash + "&s=signature",
    cloudinary.replace("/upload/", "/upload/c_fill,w_200/"),
    cloudinary.replace("/upload/", "/upload/s--signature--/"),
    cloudinary + "?__cld_token__=signature",
  ])("uses the original URL when a rendition cannot be built for %s", (url) => {
    expect(imageSources(url, [480, 800], "100vw")).toEqual({ src: url });
  });

  it("sets responsive feed sources and opens the original when the viewer is requested", async () => {
    render(
      <PostMedia media={[{ id: "photo", url: unsplash, type: "IMAGE", alt: "Photo", width: 1200, height: 800 }]} />,
    );
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute(
      "srcset",
      expect.stringContaining(unsplash.replace("w=1200&h=800", "w=480&h=320") + " 480w"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Photo" }));
    const viewer = await screen.findByRole("dialog", { name: "Image" });
    expect(within(viewer).getByRole("img", { name: "Photo" })).toHaveAttribute("src", unsplash);
  });
});
