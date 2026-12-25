import type { AuthUser } from "@shared/types";

export const API = "http://localhost:3000";
export const apiPath = (path: string) => `${API}${path}`;

export const TOKEN_KEY = "odin_book_token";

export const demoUser: AuthUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "demo@example.com",
  username: "Demo Account",
  handler: "demo",
  avatar: null,
  banner: null,
  about: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  isDemo: true,
};

export const regularUser: AuthUser = {
  ...demoUser,
  id: "22222222-2222-4222-8222-222222222222",
  email: "ada@example.com",
  username: "Ada",
  handler: "ada",
  isDemo: false,
};
