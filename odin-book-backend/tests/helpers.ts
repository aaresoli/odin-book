import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import prisma from "../src/db/prisma.js";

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
  overrides: Partial<{ email: string; username: string; handler: string }> = {},
): Promise<TestUser> => {
  counter += 1;
  const password = "supersecret";
  const hashed = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email: overrides.email ?? `user${counter}-${Date.now()}@example.com`,
      username: overrides.username ?? `User ${counter}`,
      handler: overrides.handler ?? `user_${counter}_${Date.now()}`,
      password: hashed,
    },
  });
  const token = jwt.sign(
    {
      id: user.id,
      email: user.email,
      username: user.username,
      handler: user.handler,
      avatar: user.avatar,
      about: user.about,
      banner: user.banner,
      avatarPublicId: user.avatarPublicId,
      bannerPublicId: user.bannerPublicId,
    },
    process.env.JWT_SECRET as string,
    { expiresIn: "1h" },
  );
  return { ...user, token, password };
};

export const authHeader = (token: string) => ({
  Authorization: `Bearer ${token}`,
});
