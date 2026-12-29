import { z } from "zod";
import {
  MAX_ABOUT_LENGTH,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_USERNAME_LENGTH,
  displayTextSchema,
  limitSchema,
  makePaginationQuerySchema,
  multilineTextSchema,
  reportSchema,
  storableTextSchema,
} from "./common.js";

export { MAX_ABOUT_LENGTH, MAX_USERNAME_LENGTH } from "./common.js";

/** Display name: trimmed, 1–30 chars, no control/format characters (SEC-29). */
export const usernameSchema = displayTextSchema(MAX_USERNAME_LENGTH, "Display name");
/** Bio: trimmed, ≤160 chars, line breaks allowed, no other control/format chars. */
export const aboutSchema = multilineTextSchema(MAX_ABOUT_LENGTH, "Bio");

/** Cloudinary public id returned by a signed upload; `null` removes the image. */
const profileImagePublicIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .nullable()
  .meta({ description: "`public_id` of your own upload for this purpose; `null` removes the image." });

/** `PATCH /api/user/me` */
export const updateProfileSchema = z.object({
  username: usernameSchema.optional(),
  about: aboutSchema.optional(),
  avatarPublicId: profileImagePublicIdSchema.optional(),
  bannerPublicId: profileImagePublicIdSchema.optional(),
});

/** `POST /api/user/:id/report` */
export const reportUserSchema = reportSchema;

/** `GET /api/user/search?query&limit` (queries shorter than 2 chars return no users). */
export const userSearchQuerySchema = z.object({
  query: storableTextSchema("Search").trim().max(MAX_SEARCH_QUERY_LENGTH).default(""),
  limit: limitSchema(10, 20),
});

/** `GET /api/user/suggested?limit` */
export const suggestedUsersQuerySchema = z.object({ limit: limitSchema(3, 20) });

/** followers / following / muted / blocked lists. */
export const userListQuerySchema = makePaginationQuerySchema();

/** `GET /api/user/notifications?cursor&limit&filter` (`filter=mentions`: mentions, replies and quotes). */
export const notificationsQuerySchema = makePaginationQuerySchema().extend({
  filter: z.enum(["mentions"]).optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type NotificationFilter = NonNullable<z.infer<typeof notificationsQuerySchema>["filter"]>;
export type UserSearchQuery = z.infer<typeof userSearchQuerySchema>;
