import request from "supertest";
import prisma from "../../src/db/prisma.js";
import { authHeader, createTestUser, type TestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

export { authHeader, createTestUser, prisma, type TestUser };

export const api = () => request(getTestApp());

export const CLOUDINARY_ENV = {
  CLOUDINARY_CLOUD_NAME: "odin-test-cloud",
  CLOUDINARY_API_KEY: "123456789012345",
  CLOUDINARY_API_SECRET: "test-api-secret-value",
};

/** Sets fake Cloudinary credentials (nothing is ever sent over the network in tests). */
export const enableCloudinary = () => Object.assign(process.env, CLOUDINARY_ENV);
export const disableCloudinary = () => {
  for (const key of Object.keys(CLOUDINARY_ENV)) delete process.env[key];
};

export const ownPublicId = (userId: string, purpose: "post" | "avatar" | "banner" = "post") =>
  `odin-book/${userId}/${purpose}/${crypto.randomUUID()}`;

export const post = async (user: TestUser, body: Record<string, unknown>) => {
  const res = await api().post("/api/post").set(authHeader(user.token)).send(body);
  if (res.status !== 201) throw new Error(`create post failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string; [key: string]: unknown };
};

export const block = (blockerId: string, blockedUserId: string) =>
  prisma.block.create({ data: { blockerId, blockedUserId } });
export const mute = (muterId: string, mutedUserId: string) =>
  prisma.mute.create({ data: { muterId, mutedUserId } });
export const follow = (followerId: string, followingId: string) =>
  prisma.follows.create({ data: { followerId, followingId } });

/** Sets a post's createdAt (and its hashtag rows') to a fixed time, for ordering tests. */
export const setCreatedAt = async (postId: string, date: Date) => {
  await prisma.post.update({ where: { id: postId }, data: { createdAt: date } });
  await prisma.postHashtag.updateMany({ where: { postId }, data: { createdAt: date } });
};

export const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
