import { z } from "zod";

export const MAX_POST_LENGTH = 300;
export const MAX_POST_MEDIA = 4;

export const mediaTypeSchema = z.enum(["IMAGE", "VIDEO", "GIF"]);

export const mediaItemSchema = z.object({
  url: z.string().url(),
  type: mediaTypeSchema,
  urlPublicId: z.string().nullable().optional(),
});

export const createPostSchema = z
  .object({
    content: z
      .string()
      .max(MAX_POST_LENGTH, `Posts cannot exceed ${MAX_POST_LENGTH} characters`)
      .optional(),
    parentId: z.string().uuid().optional(),
    quotedPostId: z.string().uuid().optional(),
    media: z.array(mediaItemSchema).max(MAX_POST_MEDIA).optional(),
    gif: z.string().url().optional(),
  })
  .refine(
    (value) =>
      (value.content && value.content.trim().length > 0) ||
      (value.media && value.media.length > 0) ||
      Boolean(value.quotedPostId) ||
      Boolean(value.gif),
    {
      message: "Posts must include content, media, or a quoted post",
    },
  );

export const editPostSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Post content cannot be empty")
    .max(MAX_POST_LENGTH, `Posts cannot exceed ${MAX_POST_LENGTH} characters`),
});

export const reportSchema = z.object({
  reason: z.string().min(2).max(280).optional(),
});

export const feedQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  feedType: z.enum(["for-you", "following"]).default("for-you"),
});

export const profileTabSchema = z.enum(["posts", "replies", "media", "likes"]);

export const userPostsQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  tab: profileTabSchema.default("posts"),
});

export type CreatePostInput = z.infer<typeof createPostSchema>;
export type EditPostInput = z.infer<typeof editPostSchema>;
export type MediaItem = z.infer<typeof mediaItemSchema>;
export type ProfileTab = z.infer<typeof profileTabSchema>;
export type FeedType = z.infer<typeof feedQuerySchema>["feedType"];
