import type { RequestHandler } from "express";
import { z } from "zod";
import { changePasswordSchema, loginSchema, registerSchema } from "../../shared/schemas/auth.js";
import { hashtagSchema, reportSchema, uuidSchema } from "../../shared/schemas/common.js";
import { conversationsQuerySchema, messagesQuerySchema, sendMessageSchema } from "../../shared/schemas/messages.js";
import {
  bookmarksQuerySchema,
  createPostSchema,
  editPostSchema,
  feedQuerySchema,
  postInteractionUsersQuerySchema,
  postSearchQuerySchema,
  repliesQuerySchema,
  userPostsQuerySchema,
} from "../../shared/schemas/posts.js";
import * as responses from "../../shared/schemas/responses.js";
import {
  notificationsQuerySchema,
  reportUserSchema,
  suggestedUsersQuerySchema,
  updateProfileSchema,
  userListQuerySchema,
  userSearchQuerySchema,
} from "../../shared/schemas/users.js";
import { READ_TUNNEL_PATH } from "./middleware/readTunnel.js";
import { presenceQuerySchema } from "./modules/realtime/realtime.routes.js";
import { signUploadSchema } from "./modules/uploads/uploads.controller.js";

/**
 * The OpenAPI 3.1 document (`GET /api/openapi.json`), generated from the zod schemas that
 * validate requests and type responses. Adding a route means adding it to {@link operations}:
 * `tests/platform/openapi.platform.test.ts` compares the list with the app's real routes.
 */

/** A schema with an `id` (JSON body), or a response that isn't JSON or has no body. */
type ResponseSpec = z.ZodType | { description: string; content?: Record<string, { schema: object }> };

export interface Operation {
  method: "get" | "post" | "put" | "patch" | "delete";
  /** Express syntax (`/api/post/:postId`); its parameters are described in {@link PATH_PARAMS}. */
  path: string;
  summary: string;
  description?: string;
  tag: "Platform" | "Auth" | "Posts" | "Users" | "Notifications" | "Messages" | "Uploads" | "Realtime";
  /** Bearer token; `optional` when it depends on the request. Default: required. */
  auth?: "none" | "optional";
  query?: z.ZodObject;
  body?: z.ZodType;
  /** By status. `400`, `401` and `429` errors are added where they apply to every such route. */
  responses: Partial<Record<number, ResponseSpec>>;
}

const error = responses.apiErrorSchema;
const noContent: ResponseSpec = { description: "Done; no body." };

const userId = uuidSchema.meta({ description: "User id. A malformed id is a `404`." });
const postId = uuidSchema.meta({ description: "Post id. A malformed id is a `404`." });
const handler = z.string().meta({ description: 'Handle, ignoring case and a leading "@".' });

/** Every path parameter the API uses, by name. */
const PATH_PARAMS: Record<string, z.ZodType> = { userId, postId, handler, tag: hashtagSchema };

const interactions = (kind: "like" | "repost" | "bookmark", schema: z.ZodType): Operation[] => [
  {
    method: "put",
    path: `/api/post/:postId/${kind}`,
    summary: `Add a ${kind}`,
    description: "Idempotent; answers with the resulting state.",
    tag: "Posts",
    responses: { 200: schema, 403: error, 404: error },
  },
  {
    method: "delete",
    path: `/api/post/:postId/${kind}`,
    summary: `Remove a ${kind}`,
    description: "Idempotent; answers with the resulting state. Works on posts that are now hidden from you.",
    tag: "Posts",
    responses: { 200: schema, 404: error },
  },
];

const relationship = (kind: "follow" | "mute" | "block", schema: z.ZodType): Operation[] => [
  {
    method: "put",
    path: `/api/user/:userId/${kind}`,
    summary: `Start to ${kind} a user`,
    description:
      kind === "block"
        ? "Idempotent. Also removes follows and notifications between the two users."
        : "Idempotent; answers with the resulting state.",
    tag: "Users",
    responses: { 200: schema, 400: error, ...(kind === "follow" ? { 403: error } : {}), 404: error },
  },
  {
    method: "delete",
    path: `/api/user/:userId/${kind}`,
    summary: `Stop: un${kind} a user`,
    description: "Idempotent; answers with the resulting state.",
    tag: "Users",
    responses: { 200: schema, 400: error, 404: error },
  },
];

export const operations: readonly Operation[] = [
  // ---- Platform ----
  {
    method: "get",
    path: "/health",
    summary: "Liveness",
    tag: "Platform",
    auth: "none",
    responses: { 200: responses.healthResponseSchema },
  },
  {
    method: "get",
    path: "/health/ready",
    summary: "Readiness: database and Redis",
    tag: "Platform",
    auth: "none",
    responses: { 200: responses.readinessResponseSchema, 503: responses.readinessResponseSchema },
  },
  {
    method: "post",
    path: READ_TUNNEL_PATH,
    summary: "Read tunnel: run any GET through one URL",
    description:
      "Answers exactly like `GET <path>`: same auth, validation, status, body and `ETag`. For cross-origin browser clients, which pay a CORS preflight per URL.",
    tag: "Platform",
    auth: "optional",
    body: z.object({
      path: z
        .string()
        .max(2048)
        .meta({ description: "An `/api/…` path with its query string; no whitespace, `#` or `\\`." }),
    }),
    responses: {
      200: { description: "Whatever `GET <path>` answers.", content: { "application/json": { schema: {} } } },
    },
  },

  // ---- Auth ----
  {
    method: "post",
    path: "/api/auth/register",
    summary: "Create an account",
    tag: "Auth",
    auth: "none",
    body: registerSchema,
    responses: { 201: responses.authResponseSchema, 409: error },
  },
  {
    method: "post",
    path: "/api/auth/login",
    summary: "Sign in",
    tag: "Auth",
    auth: "none",
    body: loginSchema,
    responses: { 200: responses.authResponseSchema, 401: error },
  },
  {
    method: "get",
    path: "/api/auth/me",
    summary: "The signed-in user",
    tag: "Auth",
    responses: { 200: responses.authUserSchema },
  },
  {
    method: "post",
    path: "/api/auth/password",
    summary: "Change the password",
    description: "Revokes every other session and returns a new token. Not for the demo account.",
    tag: "Auth",
    body: changePasswordSchema,
    responses: { 200: responses.passwordChangeResponseSchema, 403: error, 409: error },
  },
  {
    method: "post",
    path: "/api/auth/logout-all",
    summary: "Revoke every token, this one included",
    description: "Not for the demo account.",
    tag: "Auth",
    responses: { 204: noContent, 403: error },
  },

  // ---- Posts ----
  {
    method: "get",
    path: "/api/post",
    summary: "Home feed",
    tag: "Posts",
    query: feedQuerySchema,
    responses: { 200: responses.feedResponseSchema },
  },
  {
    method: "post",
    path: "/api/post",
    summary: "Create a post, reply or quote",
    description: "The demo account can't attach uploaded media.",
    tag: "Posts",
    body: createPostSchema,
    responses: { 201: responses.postSchema, 403: error, 404: error, 415: error, 503: error },
  },
  {
    method: "get",
    path: "/api/post/bookmarks",
    summary: "Your bookmarks, newest first",
    tag: "Posts",
    query: bookmarksQuerySchema,
    responses: { 200: responses.postListResponseSchema },
  },
  {
    method: "get",
    path: "/api/post/search",
    summary: "Search posts",
    tag: "Posts",
    query: postSearchQuerySchema,
    responses: { 200: responses.postListResponseSchema },
  },
  {
    method: "get",
    path: "/api/post/trends",
    summary: "Trending hashtags of the last 7 days",
    tag: "Posts",
    responses: { 200: responses.trendsResponseSchema },
  },
  {
    method: "get",
    path: "/api/post/tag/:tag",
    summary: "Posts with a hashtag",
    tag: "Posts",
    query: repliesQuerySchema,
    responses: { 200: responses.hashtagPostsResponseSchema },
  },
  {
    method: "get",
    path: "/api/post/user/:handler",
    summary: "A profile tab: posts, replies, media or likes",
    description: "Likes are visible to their owner only (`403 likes_private`).",
    tag: "Posts",
    query: userPostsQuerySchema,
    responses: { 200: responses.userPostsResponseSchema, 403: error, 404: error },
  },
  {
    method: "get",
    path: "/api/post/:postId",
    summary: "One post",
    description: "Counts a view.",
    tag: "Posts",
    responses: { 200: responses.postSchema, 404: error },
  },
  {
    method: "patch",
    path: "/api/post/:postId",
    summary: "Edit your post",
    tag: "Posts",
    body: editPostSchema,
    responses: { 200: responses.postSchema, 404: error, 415: error },
  },
  {
    method: "delete",
    path: "/api/post/:postId",
    summary: "Delete your post",
    tag: "Posts",
    responses: { 204: noContent, 404: error },
  },
  {
    method: "get",
    path: "/api/post/:postId/replies",
    summary: "A post and its replies",
    tag: "Posts",
    query: repliesQuerySchema,
    responses: { 200: responses.repliesResponseSchema, 404: error },
  },
  {
    method: "get",
    path: "/api/post/:postId/likes/users",
    summary: "Who liked a post",
    tag: "Posts",
    query: postInteractionUsersQuerySchema,
    responses: { 200: responses.userListResponseSchema, 404: error },
  },
  {
    method: "get",
    path: "/api/post/:postId/reposts/users",
    summary: "Who reposted a post",
    tag: "Posts",
    query: postInteractionUsersQuerySchema,
    responses: { 200: responses.userListResponseSchema, 404: error },
  },
  ...interactions("like", responses.likeStateResponseSchema),
  ...interactions("repost", responses.repostStateResponseSchema),
  ...interactions("bookmark", responses.bookmarkStateResponseSchema),
  {
    method: "post",
    path: "/api/post/:postId/report",
    summary: "Report a post",
    description: "Idempotent: one report per user and post.",
    tag: "Posts",
    body: reportSchema,
    responses: { 201: responses.successResponseSchema, 404: error },
  },

  // ---- Users ----
  {
    method: "get",
    path: "/api/user/me",
    summary: "Your own profile",
    tag: "Users",
    responses: { 200: responses.profileUserSchema },
  },
  {
    method: "patch",
    path: "/api/user/me",
    summary: "Edit your profile",
    description: "Not for the demo account.",
    tag: "Users",
    body: updateProfileSchema,
    responses: { 200: responses.authUserSchema, 403: error, 415: error, 503: error },
  },
  {
    method: "get",
    path: "/api/user/me/muted",
    summary: "Accounts you mute",
    tag: "Users",
    query: userListQuerySchema,
    responses: { 200: responses.userListResponseSchema },
  },
  {
    method: "get",
    path: "/api/user/me/blocked",
    summary: "Accounts you block",
    tag: "Users",
    query: userListQuerySchema,
    responses: { 200: responses.userListResponseSchema },
  },
  {
    method: "get",
    path: "/api/user/search",
    summary: "Search users",
    description: "Queries shorter than 2 characters return no users.",
    tag: "Users",
    query: userSearchQuerySchema,
    responses: { 200: responses.usersResponseSchema },
  },
  {
    method: "get",
    path: "/api/user/suggested",
    summary: "Who to follow",
    tag: "Users",
    query: suggestedUsersQuerySchema,
    responses: { 200: responses.usersResponseSchema },
  },
  {
    method: "get",
    path: "/api/user/:handler",
    summary: "A user's profile",
    tag: "Users",
    responses: { 200: responses.profileUserSchema, 404: error },
  },
  {
    method: "get",
    path: "/api/user/:handler/followers",
    summary: "A user's followers, newest first",
    tag: "Users",
    query: userListQuerySchema,
    responses: { 200: responses.userListResponseSchema, 404: error },
  },
  {
    method: "get",
    path: "/api/user/:handler/following",
    summary: "Accounts a user follows, newest first",
    tag: "Users",
    query: userListQuerySchema,
    responses: { 200: responses.userListResponseSchema, 404: error },
  },
  ...relationship("follow", responses.followStateResponseSchema),
  ...relationship("mute", responses.muteStateResponseSchema),
  ...relationship("block", responses.blockStateResponseSchema),
  {
    method: "post",
    path: "/api/user/:userId/report",
    summary: "Report a user",
    description: "Idempotent: one report per user pair.",
    tag: "Users",
    body: reportUserSchema,
    responses: { 201: responses.successResponseSchema, 404: error },
  },

  // ---- Notifications ----
  {
    method: "get",
    path: "/api/user/notifications",
    summary: "Your notifications, newest first",
    description: "`filter=mentions` keeps mentions, replies and quotes.",
    tag: "Notifications",
    query: notificationsQuerySchema,
    responses: { 200: responses.notificationsResponseSchema },
  },
  {
    method: "get",
    path: "/api/user/notifications/unread-count",
    summary: "Number of unread notifications",
    tag: "Notifications",
    responses: { 200: responses.countResponseSchema },
  },
  {
    method: "post",
    path: "/api/user/notifications/read-all",
    summary: "Mark every notification read",
    tag: "Notifications",
    responses: { 200: responses.successResponseSchema },
  },

  // ---- Messages ----
  {
    method: "get",
    path: "/api/messages/conversations",
    summary: "Your conversations, latest first",
    tag: "Messages",
    query: conversationsQuerySchema,
    responses: { 200: responses.conversationsResponseSchema },
  },
  {
    method: "get",
    path: "/api/messages/unread-count",
    summary: "Number of unread messages",
    tag: "Messages",
    responses: { 200: responses.countResponseSchema },
  },
  {
    method: "get",
    path: "/api/messages/:userId",
    summary: "The thread with a user",
    description: "No side effects: mark it read with `POST /api/messages/{userId}/read`.",
    tag: "Messages",
    query: messagesQuerySchema,
    responses: { 200: responses.messagesResponseSchema, 403: error, 404: error },
  },
  {
    method: "post",
    path: "/api/messages/:userId",
    summary: "Send a message",
    tag: "Messages",
    body: sendMessageSchema,
    responses: { 201: responses.messageSchema, 403: error, 404: error },
  },
  {
    method: "post",
    path: "/api/messages/:userId/read",
    summary: "Mark a thread read",
    tag: "Messages",
    responses: { 200: responses.markReadResponseSchema, 400: error, 404: error },
  },
  {
    method: "post",
    path: "/api/messages/:userId/typing",
    summary: "Tell a user you are typing",
    tag: "Messages",
    responses: { 204: noContent, 400: error, 403: error, 404: error },
  },

  // ---- Uploads ----
  {
    method: "post",
    path: "/api/uploads/sign",
    summary: "Sign a direct upload to Cloudinary",
    description:
      "POST the file to `uploadUrl` as multipart with every entry of `fields`, then send its `public_id` back as `publicId`. Videos are for posts only. Not for the demo account.",
    tag: "Uploads",
    body: signUploadSchema,
    responses: { 200: responses.uploadSignResponseSchema, 403: error, 503: error },
  },

  // ---- Realtime ----
  {
    method: "post",
    path: "/api/realtime/ticket",
    summary: "Get a single-use ticket for the event stream",
    tag: "Realtime",
    responses: { 200: responses.realtimeTicketResponseSchema },
  },
  {
    method: "get",
    path: "/api/realtime/stream",
    summary: "Server-sent events",
    description:
      "Authenticated by the ticket, as `EventSource` can't send headers. The events and their payloads are listed in docs/api.md.",
    tag: "Realtime",
    auth: "none",
    query: z.object({ ticket: z.string().meta({ description: "From `POST /api/realtime/ticket`." }) }),
    responses: {
      200: { description: "An open event stream.", content: { "text/event-stream": { schema: { type: "string" } } } },
      401: error,
    },
  },
  {
    method: "get",
    path: "/api/realtime/presence",
    summary: "Which of your DM partners are online",
    tag: "Realtime",
    query: presenceQuerySchema.partial(),
    responses: { 200: responses.presenceResponseSchema },
  },
];

const STATUS_TEXT: Record<number, string> = {
  200: "OK",
  201: "Created",
  400: "Invalid input",
  401: "Missing, invalid or revoked credentials",
  403: "Not allowed",
  404: "Not found, or hidden from you",
  409: "Already taken, or changed by another request",
  415: "Send JSON, not multipart",
  429: "Rate limited; see `Retry-After`",
  503: "Not available on this server",
};

const COMPONENT_PREFIX = "#/components/schemas/";

type JsonSchema = Record<string, unknown>;

/** Drops `$schema`/`$id`: the OpenAPI document sets the dialect and the location. */
const bare = ({ $schema: _schema, $id: _id, ...schema }: JsonSchema): JsonSchema => schema;

const requestSchema = (schema: z.ZodType) => bare(z.toJSONSchema(schema, { io: "input" }));

/** Schemas with an `id`, as `components.schemas`. */
const componentSchemas = (): Record<string, JsonSchema> => {
  const { schemas } = z.toJSONSchema(z.globalRegistry, {
    uri: (id) => `${COMPONENT_PREFIX}${id}`,
    override: ({ jsonSchema }) => {
      // Strict for our tests, open for clients: a new response field is not a breaking change.
      if (jsonSchema.additionalProperties === false) delete jsonSchema.additionalProperties;
      // `format` says it; zod's date and UUID patterns are long and add nothing.
      if (jsonSchema.format === "date-time" || jsonSchema.format === "uuid") delete jsonSchema.pattern;
    },
  });
  return Object.fromEntries(Object.entries(schemas).map(([id, schema]) => [id, bare(schema)]));
};

const toResponse = (status: string, spec: ResponseSpec) => {
  if (!(spec instanceof z.ZodType)) return spec;
  const id = spec.meta()?.id;
  if (!id) throw new Error("Response schemas need an id (shared/schemas/responses.ts)");
  return {
    description: STATUS_TEXT[Number(status)],
    content: { "application/json": { schema: { $ref: `${COMPONENT_PREFIX}${id}` } } },
  };
};

const toParameters = (schema: z.ZodObject, location: "path" | "query") => {
  const { properties = {}, required = [] } = z.toJSONSchema(schema, { io: "input" });
  return Object.entries(properties).map(([name, property]) => {
    const { description, ...rest } = property as JsonSchema;
    return {
      name,
      in: location,
      required: location === "path" || required.includes(name),
      ...(description ? { description } : {}),
      schema: rest,
    };
  });
};

const pathParams = (path: string) =>
  z.object(Object.fromEntries([...path.matchAll(/:(\w+)/g)].map(([, name]) => [name, PATH_PARAMS[name]])));

/** `/api/post/:postId` → `/api/post/{postId}`. */
export const toOpenApiPath = (path: string): string => path.replace(/:(\w+)/g, "{$1}");

/** `get /api/post/:postId/likes/users` → `getPostPostIdLikesUsers`. */
const operationId = ({ method, path }: Operation) =>
  method +
  path
    .replace(/^\/api/, "")
    .split(/[^A-Za-z]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");

const toOperation = (operation: Operation) => {
  const { path, auth, query, body } = operation;
  const all: Operation["responses"] = {
    ...(query || body ? { 400: error } : {}),
    ...(auth === "none" ? {} : { 401: error }),
    ...(path.startsWith("/api/") ? { 429: error } : {}),
    ...operation.responses,
  };
  const parameters = [...toParameters(pathParams(path), "path"), ...(query ? toParameters(query, "query") : [])];
  return {
    operationId: operationId(operation),
    summary: operation.summary,
    ...(operation.description ? { description: operation.description } : {}),
    tags: [operation.tag],
    security: auth === "none" ? [] : [{ bearerAuth: [] }, ...(auth === "optional" ? [{}] : [])],
    ...(parameters.length ? { parameters } : {}),
    ...(body
      ? {
          requestBody: {
            // A missing body is validated as `{}` (middleware/validate.ts).
            required: !body.safeParse({}).success,
            content: { "application/json": { schema: requestSchema(body) } },
          },
        }
      : {}),
    responses: Object.fromEntries(
      Object.entries(all).map(([status, spec]) => [status, toResponse(status, spec as ResponseSpec)]),
    ),
  };
};

/** Major version of the API contract, as in package.json. */
export const API_VERSION = "2.0.0";

export const buildOpenApiDocument = () => {
  const paths: Record<string, Record<string, ReturnType<typeof toOperation>>> = {};
  for (const operation of operations) {
    (paths[toOpenApiPath(operation.path)] ??= {})[operation.method] = toOperation(operation);
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Odin Book API",
      version: API_VERSION,
      description:
        "REST and server-sent events. Lists are paginated with an opaque `cursor`; every error is an `ApiError`.",
      license: { name: "ISC", identifier: "ISC" },
    },
    servers: [{ url: "/" }],
    tags: [...new Set(operations.map((operation) => operation.tag))].map((name) => ({ name })),
    paths,
    components: {
      schemas: componentSchemas(),
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    },
  };
};

let documentJson: string | undefined;

/** `GET /api/openapi.json`: public, built on first use. It only changes with a deploy. */
export const serveOpenApiDocument: RequestHandler = (_req, res) => {
  documentJson ??= JSON.stringify(buildOpenApiDocument());
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.type("json").send(documentJson);
};
