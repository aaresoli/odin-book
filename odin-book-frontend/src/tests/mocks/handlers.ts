import { HttpResponse, http } from "msw";
import type {
  ApiError,
  AuthResponse,
  AuthUser,
  FollowStateResponse,
  PasswordChangeResponse,
  PresenceResponse,
  RealtimeTicketResponse,
} from "@shared/types";
import { apiPath, demoUser, regularUser } from "./fixtures";
import { socialHandlers } from "./socialHandlers";

/**
 * Default MSW handlers. Response bodies are typed with the API contract (`@shared/types`) so a
 * mock that drifts from the real shape fails typecheck. Override per test with `server.use(...)`.
 */
const tokens: Record<string, AuthUser> = {
  "demo-token": demoUser,
  "test-token": regularUser,
};

const errorBody = (code: ApiError["code"], message: string): ApiError => ({ code, message });

const userForRequest = (request: Request): AuthUser | null => {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.replace(/^Bearer /, "");
  return tokens[token] ?? null;
};

const unauthorized = () => HttpResponse.json(errorBody("unauthorized", "Invalid or expired session"), { status: 401 });

export const handlers = [
  http.post(apiPath("/api/auth/login"), async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string };
    if (body.password === "wrong") {
      return HttpResponse.json(errorBody("unauthorized", "Invalid email or password"), { status: 401 });
    }
    const user = body.email === demoUser.email ? demoUser : regularUser;
    return HttpResponse.json<AuthResponse>({
      token: user === demoUser ? "demo-token" : "test-token",
      user,
    });
  }),

  http.post(apiPath("/api/auth/register"), async ({ request }) => {
    const body = (await request.json()) as { email: string; username: string; handler: string };
    if (body.email === "taken@example.com") {
      return HttpResponse.json(errorBody("conflict", "Email already in use"), { status: 409 });
    }
    return HttpResponse.json<AuthResponse>(
      {
        success: true,
        token: "test-token",
        user: { ...regularUser, email: body.email, username: body.username, handler: body.handler },
      },
      { status: 201 },
    );
  }),

  ...["/api/auth/me", "/api/auth/verify-token"].map((path) =>
    http.get(apiPath(path), ({ request }) => {
      const user = userForRequest(request);
      return user ? HttpResponse.json<AuthUser>(user) : unauthorized();
    }),
  ),

  http.post(apiPath("/api/auth/password"), async ({ request }) => {
    const user = userForRequest(request);
    if (!user) return unauthorized();
    if (user.isDemo)
      return HttpResponse.json(errorBody("demo_read_only", "Demo account is read-only"), { status: 403 });
    const body = (await request.json()) as { currentPassword: string };
    if (body.currentPassword !== "old-password") {
      return HttpResponse.json(errorBody("invalid_password", "Current password is incorrect"), { status: 400 });
    }
    tokens["rotated-token"] = user;
    return HttpResponse.json<PasswordChangeResponse>({ token: "rotated-token" });
  }),

  http.post(apiPath("/api/auth/logout-all"), ({ request }) =>
    userForRequest(request) ? new HttpResponse(null, { status: 204 }) : unauthorized(),
  ),

  http.post(apiPath("/api/realtime/ticket"), ({ request }) =>
    userForRequest(request)
      ? HttpResponse.json<RealtimeTicketResponse>({ ticket: "ticket-1", expiresIn: 60 })
      : unauthorized(),
  ),

  http.get(apiPath("/api/realtime/presence"), () => HttpResponse.json<PresenceResponse>({ online: [] })),

  http.post(apiPath("/api/user/:userId/follow"), () => HttpResponse.json({ success: true, following: true })),
  http.put(apiPath("/api/user/:userId/follow"), () =>
    HttpResponse.json<FollowStateResponse>({ following: true, followerCount: 1 }),
  ),

  ...socialHandlers,
];
