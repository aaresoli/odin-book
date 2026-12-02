import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { Post } from "@shared/types";
import { queryKeys } from "../../shared/api/queryKeys";
import {
  findCachedPost,
  prependToList,
  removePostEverywhere,
  restorePosts,
  snapshotPosts,
  updatePostEverywhere,
} from "../../shared/lib/postCache";
import { asFeedItem, infinite, makePost, viewer } from "../mocks/posts";

const like = (post: Post): Post => ({
  ...post,
  viewer: { ...post.viewer, liked: true },
  _count: { ...post._count, likes: post._count.likes + 1 },
});

const setup = () => {
  const qc = new QueryClient();
  const target = makePost();
  const quoting = makePost({ quotedPostId: target.id, quotedPost: target });
  qc.setQueryData(
    queryKeys.posts.feed("for-you"),
    infinite([asFeedItem(target), asFeedItem(target, viewer), asFeedItem(quoting)]),
  );
  qc.setQueryData(queryKeys.posts.detail(target.id), target);
  qc.setQueryData(queryKeys.posts.replies(target.id), infinite([], { parentPost: target }));
  qc.setQueryData(queryKeys.posts.tag("world"), infinite([target]));
  qc.setQueryData(queryKeys.posts.user("grace", "likes"), infinite([quoting]));
  return { qc, target, quoting };
};

type Page = { pages: Array<{ posts: Post[]; parentPost?: Post }> };

describe("postCache", () => {
  it("updates every copy: feeds (incl. reposts), detail, thread parent, hashtag lists and quoted copies", () => {
    const { qc, target } = setup();
    updatePostEverywhere(qc, target.id, like);

    const feed = qc.getQueryData<Page>(queryKeys.posts.feed("for-you"))!.pages[0].posts;
    expect(feed[0].viewer.liked).toBe(true);
    expect(feed[1].viewer.liked).toBe(true);
    expect(feed[2].quotedPost?.viewer.liked).toBe(true);
    expect(feed[2].viewer.liked).toBe(false);
    expect(qc.getQueryData<Post>(queryKeys.posts.detail(target.id))!._count.likes).toBe(3);
    expect(qc.getQueryData<Page>(queryKeys.posts.replies(target.id))!.pages[0].parentPost!.viewer.liked).toBe(true);
    expect(qc.getQueryData<Page>(queryKeys.posts.tag("world"))!.pages[0].posts[0].viewer.liked).toBe(true);
    expect(
      qc.getQueryData<Page>(queryKeys.posts.user("grace", "likes"))!.pages[0].posts[0].quotedPost!.viewer.liked,
    ).toBe(true);
  });

  it("keeps untouched caches referentially equal", () => {
    const { qc, target } = setup();
    const other = makePost();
    qc.setQueryData(queryKeys.posts.bookmarks(""), infinite([other]));
    const before = qc.getQueryData(queryKeys.posts.bookmarks(""));
    updatePostEverywhere(qc, target.id, like);
    expect(qc.getQueryData(queryKeys.posts.bookmarks(""))).toBe(before);
  });

  it("removes a deleted post everywhere and marks quotes of it unavailable", () => {
    const { qc, target, quoting } = setup();
    removePostEverywhere(qc, target.id);
    const feed = qc.getQueryData<Page>(queryKeys.posts.feed("for-you"))!.pages[0].posts;
    expect(feed.map((p) => p.id)).toEqual([quoting.id]);
    expect(feed[0].quotedPost).toBeNull();
    expect(feed[0].quoteUnavailable).toBe(true);
    expect(qc.getQueryData(queryKeys.posts.detail(target.id))).toBeUndefined();
    expect(qc.getQueryData<Page>(queryKeys.posts.tag("world"))!.pages[0].posts).toHaveLength(0);
  });

  it("restores a full snapshot", () => {
    const { qc, target } = setup();
    const snapshot = snapshotPosts(qc);
    updatePostEverywhere(qc, target.id, like);
    restorePosts(qc, snapshot);
    expect(findCachedPost(qc, target.id)!.viewer.liked).toBe(false);
    expect(qc.getQueryData<Page>(queryKeys.posts.feed("for-you"))!.pages[0].posts[2].quotedPost!.viewer.liked).toBe(
      false,
    );
  });

  it("prepends without duplicating timeline entries", () => {
    const { qc } = setup();
    const fresh = asFeedItem(makePost({ author: viewer, authorId: viewer.id }));
    prependToList(qc, queryKeys.posts.feed("for-you"), fresh);
    prependToList(qc, queryKeys.posts.feed("for-you"), fresh);
    prependToList(qc, queryKeys.posts.feed("following"), fresh); // not cached: no-op
    const feed = qc.getQueryData<Page>(queryKeys.posts.feed("for-you"))!.pages[0].posts;
    expect(feed[0].id).toBe(fresh.id);
    expect(feed).toHaveLength(4);
    expect(qc.getQueryData(queryKeys.posts.feed("following"))).toBeUndefined();
  });
});
