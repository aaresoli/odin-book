import type { Request, Response } from "express";
import {
  reportUserSchema,
  suggestedUsersQuerySchema,
  userListQuerySchema,
  userSearchQuerySchema,
} from "../../../../shared/schemas/users.js";
import { getProfileUserByHandler } from "../../lib/serializers/user.js";
import { param, uuidParam } from "../../lib/params.js";
import { getValidated } from "../../middleware/validate.js";
import prisma from "../../db/prisma.js";
import * as relationships from "./relationships.service.js";
import * as users from "./users.service.js";

const targetId = (req: Request) => uuidParam(req, "userId", "User not found");

// ---- Profiles ----

/** `GET /api/user/:handler` → `ProfileUser`. */
export const getProfile = async (req: Request, res: Response): Promise<void> => {
  const handle = param(req, "handler");
  await users.resolveHandle(handle); // consistent 404 for malformed handles
  res.json(await getProfileUserByHandler(req.user.id, handle));
};

/** `GET /api/user/me` → the viewer's own `ProfileUser`. */
export const getOwnProfile = async (req: Request, res: Response): Promise<void> => {
  res.json(await getProfileUserByHandler(req.user.id, req.user.handler));
};

// ---- Follow ----

export const putFollow = async (req: Request, res: Response): Promise<void> => {
  res.json(await relationships.follow(req.user, targetId(req)));
};

export const deleteFollow = async (req: Request, res: Response): Promise<void> => {
  res.json(await relationships.unfollow(req.user, targetId(req)));
};

/** Legacy toggle (one release): `{ success, following, followerCount }`. */
export const toggleFollow = async (req: Request, res: Response): Promise<void> => {
  const id = targetId(req);
  const state = (await relationships.isFollowing(req.user.id, id, prisma))
    ? await relationships.unfollow(req.user, id)
    : await relationships.follow(req.user, id);
  res.json({ success: true, ...state });
};

// ---- Mute ----

export const putMute = async (req: Request, res: Response): Promise<void> => {
  res.json({ muting: await relationships.setMute(req.user.id, targetId(req), true) });
};

export const deleteMute = async (req: Request, res: Response): Promise<void> => {
  res.json({ muting: await relationships.setMute(req.user.id, targetId(req), false) });
};

/** Legacy toggle (one release): `{ success, active }`. */
export const toggleMute = async (req: Request, res: Response): Promise<void> => {
  const id = targetId(req);
  const next = !(await relationships.isMuting(req.user.id, id, prisma));
  res.json({ success: true, active: await relationships.setMute(req.user.id, id, next) });
};

// ---- Block ----

export const putBlock = async (req: Request, res: Response): Promise<void> => {
  res.json({ blocking: await relationships.setBlock(req.user.id, targetId(req), true) });
};

export const deleteBlock = async (req: Request, res: Response): Promise<void> => {
  res.json({ blocking: await relationships.setBlock(req.user.id, targetId(req), false) });
};

/** Legacy toggle (one release): `{ success, active }`. */
export const toggleBlock = async (req: Request, res: Response): Promise<void> => {
  const id = targetId(req);
  const next = !(await relationships.isBlocking(req.user.id, id, prisma));
  res.json({ success: true, active: await relationships.setBlock(req.user.id, id, next) });
};

// ---- Reports ----

export const reportUser = async (req: Request, res: Response): Promise<void> => {
  const id = targetId(req);
  const { reason } = getValidated(res, "body", reportUserSchema);
  await users.reportUser(req.user.id, id, reason);
  res.status(201).json({ success: true });
};

// ---- Lists ----

export const getFollowers = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit } = getValidated(res, "query", userListQuerySchema);
  res.json(await users.listFollows(req.user.id, param(req, "handler"), "followers", cursor, limit));
};

export const getFollowing = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit } = getValidated(res, "query", userListQuerySchema);
  res.json(await users.listFollows(req.user.id, param(req, "handler"), "following", cursor, limit));
};

export const getMuted = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit } = getValidated(res, "query", userListQuerySchema);
  res.json(await users.listMuted(req.user.id, cursor, limit));
};

export const getBlocked = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit } = getValidated(res, "query", userListQuerySchema);
  res.json(await users.listBlocked(req.user.id, cursor, limit));
};

export const searchUsers = async (req: Request, res: Response): Promise<void> => {
  const { query, limit } = getValidated(res, "query", userSearchQuerySchema);
  res.json({ users: await users.searchUsers(req.user.id, query, limit) });
};

export const getSuggestedUsers = async (req: Request, res: Response): Promise<void> => {
  const { limit } = getValidated(res, "query", suggestedUsersQuerySchema);
  res.json({ users: await users.suggestedUsers(req.user.id, limit) });
};

/** Legacy `GET /api/user` (one release): bare array of `UserListItem`. */
export const getAllUsers = async (req: Request, res: Response): Promise<void> => {
  res.json(await users.latestUsers(req.user.id));
};
