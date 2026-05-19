import { HttpResponse, http } from "msw";

const apiUrl =
  (import.meta.env.VITE_API_URL as string | undefined) || "http://localhost:3000";
const url = (path: string) => `${apiUrl}${path}`;

const demoUser = {
  id: "demo-id",
  email: "demo@example.com",
  username: "Demo",
  handler: "demo",
  avatar: null,
  about: null,
  banner: null,
};

export const handlers = [
  http.post(url("/api/auth/login"), async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string };
    if (body.password === "wrong") {
      return HttpResponse.json(
        { message: "Invalid email or password" },
        { status: 401 },
      );
    }
    return HttpResponse.json({ token: "test-token", user: demoUser });
  }),

  http.get(url("/api/auth/verify-token"), () =>
    HttpResponse.json({ user: demoUser }),
  ),

  http.post(url("/api/user/:userId/follow"), () =>
    HttpResponse.json({ following: true }),
  ),
];
