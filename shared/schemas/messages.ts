import { z } from "zod";
import { MAX_MESSAGE_LENGTH, makePaginationQuerySchema, storableTextSchema } from "./common.js";

export { MAX_MESSAGE_LENGTH } from "./common.js";

/** `POST /api/messages/:userId` */
export const sendMessageSchema = z.object({
  content: storableTextSchema("Message")
    .trim()
    .min(1, { error: "Message cannot be empty" })
    .max(MAX_MESSAGE_LENGTH, { error: `Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer` }),
});

/** `GET /api/messages/:userId?cursor&limit` (older pages) */
export const messagesQuerySchema = makePaginationQuerySchema(30);

/** `GET /api/messages/conversations?cursor&limit` */
export const conversationsQuerySchema = makePaginationQuerySchema();

export type SendMessageInput = z.infer<typeof sendMessageSchema>;
