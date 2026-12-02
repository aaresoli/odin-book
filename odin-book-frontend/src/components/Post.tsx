import type { FeedItem, Post as PostType } from "@shared/types";
import PostCard from "../features/posts/components/PostCard";

interface PostProps {
  post: PostType | FeedItem;
  /** Renders the focal (thread page) layout. */
  isParentPost?: boolean;
  /** @deprecated cache updates no longer need it (FE-02). */
  parentPostId?: string;
  /** @deprecated cache updates no longer need it (FE-02). */
  handler?: string;
  /** @deprecated the repost line comes from `FeedItem.repostedBy` (D10). */
  profile?: unknown;
}

/**
 * Compatibility entry point for pages outside the posts feature (Profile, Explore).
 * New code should use `features/posts/components/PostCard` directly.
 */
const Post = ({ post, isParentPost = false }: PostProps) => (
  <PostCard post={post} variant={isParentPost ? "focal" : "feed"} />
);

export default Post;
