import bcrypt from "bcrypt";
import prisma from "../src/db/prisma.js";
import { signAccessToken } from "../src/modules/auth/tokens.js";

export interface TestUser {
  id: string;
  email: string;
  username: string;
  handler: string;
  token: string;
  password: string;
}

let counter = 0;

export const createTestUser = async (
  overrides: Partial<{ email: string; username: string; handler: string; isDemo: boolean }> = {},
): Promise<TestUser> => {
  counter += 1;
  const n = counter; // capture before awaiting (safe for concurrent calls)
  const password = "supersecret";
  const hashed = await bcrypt.hash(password, 4);
  const user = await prisma.user.create({
    data: {
      email: overrides.email ?? `user${n}-${Date.now()}@example.com`,
      username: overrides.username ?? `User ${n}`,
      handler: overrides.handler ?? `user_${n}_${Date.now()}`,
      password: hashed,
      isDemo: overrides.isDemo ?? false,
    },
  });
  const token = signAccessToken(user);
  return { ...user, token, password };
};

export const authHeader = (token: string) => ({
  Authorization: `Bearer ${token}`,
});
