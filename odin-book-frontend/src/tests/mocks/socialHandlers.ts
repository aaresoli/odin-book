import { HttpResponse, http } from "msw";
import type {
  ConversationsResponse,
  CountResponse,
  Message,
  Notification,
  NotificationsResponse,
  ProfileUser,
  Relationship,
  UserListItem,
  UserListResponse,
  UserPostsResponse,
  UsersResponse,
} from "@shared/types";
import { apiPath, regularUser } from "./fixtures";

/**
 * Fixtures and default handlers for users, notifications and messages (W3-B). Defaults are
 * "empty" answers so pages render; tests override with `server.use(...)`.
 */

export const otherUser = {
  id: "33333333-3333-4333-8333-333333333333",
  username: "Grace Hopper",
  handler: "grace",
  avatar: null,
} as const;

const relationship = (overrides: Partial<Relationship> = {}): Relationship => ({
  isSelf: false,
  following: false,
  followedBy: false,
  muting: false,
  blocking: false,
  blockedBy: false,
  ...overrides,
});

export const makeProfile = (
  overrides: Partial<Omit<ProfileUser, "relationship">> & { relationship?: Partial<Relationship> } = {},
): ProfileUser => {
  const { relationship: rel, ...rest } = overrides;
  return {
    ...otherUser,
    banner: null,
    about: "Compilers and COBOL.",
    createdAt: "2025-03-01T00:00:00.000Z",
    _count: { followers: 10, following: 3, posts: 4 },
    ...rest,
    relationship: relationship(rel),
  };
};

export const makeListUser = (overrides: Partial<UserListItem> = {}): UserListItem => ({
  ...otherUser,
  about: null,
  _count: { followers: 10, following: 3 },
  relationship: { following: false, followedBy: false },
  ...overrides,
});

export const makeMessage = (overrides: Partial<Message> & Pick<Message, "id">): Message => ({
  content: "hi",
  senderId: otherUser.id,
  recipientId: regularUser.id,
  createdAt: "2026-11-30T10:00:00.000Z",
  isRead: true,
  sender: { ...otherUser },
  recipient: { id: regularUser.id, username: regularUser.username, handler: regularUser.handler, avatar: null },
  ...overrides,
});

export const makeNotification = (
  overrides: Partial<Notification> & Pick<Notification, "id" | "type">,
): Notification => ({
  isRead: false,
  createdAt: "2026-11-30T10:00:00.000Z",
  actor: { ...otherUser },
  post: { id: "p1", content: "A post", authorHandler: regularUser.handler },
  content: "stale server text",
  ...overrides,
});

const emptyUsers: UserListResponse = { users: [], nextCursor: null };

export const socialHandlers = [
  http.get(apiPath("/api/user/me/muted"), () => HttpResponse.json<UserListResponse>(emptyUsers)),
  http.get(apiPath("/api/user/me/blocked"), () => HttpResponse.json<UserListResponse>(emptyUsers)),
  http.get(apiPath("/api/user/search"), () => HttpResponse.json<UsersResponse>({ users: [] })),
  http.get(apiPath("/api/user/suggested"), () => HttpResponse.json<UsersResponse>({ users: [] })),
  http.get(apiPath("/api/user/notifications/unread-count"), () => HttpResponse.json<CountResponse>({ count: 0 })),
  http.get(apiPath("/api/user/notifications"), () =>
    HttpResponse.json<NotificationsResponse>({ notifications: [], nextCursor: null, unreadCount: 0, allRead: true }),
  ),
  http.get(apiPath("/api/user/:handle/followers"), () => HttpResponse.json<UserListResponse>(emptyUsers)),
  http.get(apiPath("/api/user/:handle/following"), () => HttpResponse.json<UserListResponse>(emptyUsers)),
  http.get(apiPath("/api/user/:handle"), ({ params }) =>
    params.handle === otherUser.handler
      ? HttpResponse.json<ProfileUser>(makeProfile())
      : HttpResponse.json({ code: "not_found", message: "User not found" }, { status: 404 }),
  ),
  http.get(apiPath("/api/post/user/:handle"), ({ params, request }) =>
    HttpResponse.json<UserPostsResponse>({
      user: makeProfile({ handler: String(params.handle) }),
      posts: [],
      nextCursor: null,
      tab: (new URL(request.url).searchParams.get("tab") ?? "posts") as UserPostsResponse["tab"],
    }),
  ),
  http.get(apiPath("/api/messages/unread-count"), () => HttpResponse.json<CountResponse>({ count: 0 })),
  http.get(apiPath("/api/messages/conversations"), () =>
    HttpResponse.json<ConversationsResponse>({ conversations: [], nextCursor: null }),
  ),
];
