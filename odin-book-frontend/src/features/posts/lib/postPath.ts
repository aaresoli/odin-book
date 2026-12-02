import type { Post } from "@shared/types";

/** In-app URL of a post's detail page. */
export const postPath = (post: Pick<Post, "id" | "author">) => `/${post.author.handler}/status/${post.id}`;
