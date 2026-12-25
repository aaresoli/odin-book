import { toast } from "@/shared/lib/toast";
import type { Post } from "@shared/types";

export const postUrl = (post: Pick<Post, "id" | "author">): string =>
  `${window.location.origin}/${post.author.handler}/status/${post.id}`;

/** Copies the post's absolute URL and confirms with a toast. */
export const copyPostLink = async (post: Pick<Post, "id" | "author">): Promise<void> => {
  try {
    await navigator.clipboard.writeText(postUrl(post));
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy the link");
  }
};
