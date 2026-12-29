import { z } from "zod";
import {
  MAX_ALT_LENGTH,
  MAX_POST_LENGTH,
  MAX_POST_MEDIA,
  MAX_SEARCH_QUERY_LENGTH,
  hashtagSchema,
  makePaginationQuerySchema,
  multilineTextSchema,
  searchQueryTextSchema,
  storableTextSchema,
  uuidSchema,
} from "./common.js";

export { MAX_ALT_LENGTH, MAX_POST_LENGTH, MAX_POST_MEDIA, reportSchema } from "./common.js";

export const mediaTypeSchema = z.enum(["IMAGE", "VIDEO", "GIF"]);
/** Media a client can upload itself (GIFs come from Giphy via `gif`). */
export const uploadMediaTypeSchema = z.enum(["IMAGE", "VIDEO"]);

const altSchema = multilineTextSchema(MAX_ALT_LENGTH, "Alt text");
const dimensionSchema = z.number().int().min(1).max(20_000);

/**
 * A Cloudinary asset uploaded through `POST /api/uploads/sign`. The server
 * checks the `odin-book/<me>/post/` prefix and builds the URL itself (D2).
 */
export const postMediaInputSchema = z.object({
  publicId: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .meta({ description: "`public_id` of your own upload, signed with purpose `post`." }),
  type: uploadMediaTypeSchema,
  alt: altSchema.optional(),
  width: dimensionSchema.optional(),
  height: dimensionSchema.optional(),
});

/** Giphy hosts only (giphy.com and its subdomains, e.g. media.giphy.com). */
export const GIPHY_HOSTNAME = /^(?:[a-z0-9-]+\.)*giphy\.com$/;

export const gifInputSchema = z.object({
  // `z.url` checks the parsed URL (which escapes a NUL) but returns the text as sent.
  url: storableTextSchema("GIF URL")
    .pipe(z.url({ protocol: /^https$/, hostname: GIPHY_HOSTNAME, error: "GIF must be a Giphy URL" }))
    .meta({ description: "HTTPS URL on giphy.com or one of its subdomains." }),
  alt: altSchema.optional(),
  width: dimensionSchema.optional(),
  height: dimensionSchema.optional(),
});

const postContentSchema = storableTextSchema("Post")
  .trim()
  .max(MAX_POST_LENGTH, { error: `Posts cannot exceed ${MAX_POST_LENGTH} characters` });

/** `POST /api/post` body (JSON only). Empty content after trim counts as none. */
export const createPostSchema = z
  .object({
    content: postContentSchema.optional(),
    parentId: uuidSchema.optional(),
    quotedPostId: uuidSchema.optional(),
    media: z.array(postMediaInputSchema).max(MAX_POST_MEDIA).optional(),
    gif: gifInputSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const mediaCount = (value.media?.length ?? 0) + (value.gif ? 1 : 0);
    if (mediaCount > MAX_POST_MEDIA) {
      ctx.addIssue({
        code: "custom",
        path: ["media"],
        message: `Posts can include at most ${MAX_POST_MEDIA} media items (GIF included)`,
      });
    }
    if (!value.content && mediaCount === 0 && !value.quotedPostId) {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "Posts must include content, media, a GIF, or a quoted post",
      });
    }
  })
  .meta({
    description: `Needs at least one of content (after trimming), media, a GIF or a quoted post, and at most ${MAX_POST_MEDIA} media items, GIF included.`,
  });

/** `PATCH /api/post/:id` body. */
export const editPostSchema = z.object({
  content: storableTextSchema("Post")
    .trim()
    .min(1, { error: "Post content cannot be empty" })
    .max(MAX_POST_LENGTH, { error: `Posts cannot exceed ${MAX_POST_LENGTH} characters` }),
});

export const feedTypeSchema = z.enum(["for-you", "following"]);
export const profileTabSchema = z.enum(["posts", "replies", "media", "likes"]);

/** `GET /api/post?feedType&cursor&limit` */
export const feedQuerySchema = makePaginationQuerySchema().extend({
  feedType: feedTypeSchema.default("for-you"),
});

/** `GET /api/post/user/:handler?tab&cursor&limit` */
export const userPostsQuerySchema = makePaginationQuerySchema().extend({
  tab: profileTabSchema.default("posts"),
});

/** `GET /api/post/:id/replies?cursor&limit` */
export const repliesQuerySchema = makePaginationQuerySchema();

/** `GET /api/post/search?query&cursor&limit` */
export const postSearchQuerySchema = makePaginationQuerySchema().extend({
  query: searchQueryTextSchema,
});

/** `GET /api/post/bookmarks?query&cursor&limit` (query optional, filters content). */
export const bookmarksQuerySchema = makePaginationQuerySchema().extend({
  query: storableTextSchema("Search")
    .trim()
    .max(MAX_SEARCH_QUERY_LENGTH)
    .optional()
    .transform((value) => (value ? value : undefined)),
});

/** `GET /api/post/tag/:tag` params. */
export const hashtagParamsSchema = z.object({ tag: hashtagSchema });

/** `GET /api/post/:id/likes/users` and `/reposts/users`. */
export const postInteractionUsersQuerySchema = makePaginationQuerySchema();

export type PostMediaInput = z.infer<typeof postMediaInputSchema>;
export type GifInput = z.infer<typeof gifInputSchema>;
export type CreatePostInput = z.infer<typeof createPostSchema>;
export type EditPostInput = z.infer<typeof editPostSchema>;
export type MediaType = z.infer<typeof mediaTypeSchema>;
export type FeedType = z.infer<typeof feedTypeSchema>;
export type ProfileTab = z.infer<typeof profileTabSchema>;
export type FeedQuery = z.infer<typeof feedQuerySchema>;
export type UserPostsQuery = z.infer<typeof userPostsQuerySchema>;
export type PostSearchQuery = z.infer<typeof postSearchQuerySchema>;
export type BookmarksQuery = z.infer<typeof bookmarksQuerySchema>;
