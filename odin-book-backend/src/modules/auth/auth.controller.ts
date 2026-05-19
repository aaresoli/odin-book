import bcrypt from "bcrypt";
import type { Request, Response } from "express";
import jwt, { type SignOptions } from "jsonwebtoken";
import { loginSchema, registerSchema } from "../../../../shared/schemas/auth.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";

const JWT_EXPIRES_IN: SignOptions["expiresIn"] = "7d";

const buildAuthPayload = (user: {
  id: string;
  email: string;
  username: string;
  handler: string;
  avatar: string | null;
  about: string | null;
  banner: string | null;
  avatarPublicId: string | null;
  bannerPublicId: string | null;
}) => ({
  id: user.id,
  email: user.email,
  username: user.username,
  handler: user.handler,
  avatar: user.avatar,
  about: user.about,
  banner: user.banner,
  avatarPublicId: user.avatarPublicId,
  bannerPublicId: user.bannerPublicId,
});

export const login = async (req: Request, res: Response): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);

  if (!parsed.success) {
    throw AppError.badRequest(parsed.error.issues[0]?.message || "Invalid credentials");
  }

  const { email, password } = parsed.data;
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    throw AppError.unauthorized("Invalid email or password");
  }

  const matches = await bcrypt.compare(password, user.password);
  if (!matches) {
    throw AppError.unauthorized("Invalid email or password");
  }

  const payload = buildAuthPayload(user);
  const token = jwt.sign(payload, process.env.JWT_SECRET as string, {
    expiresIn: JWT_EXPIRES_IN,
  });

  res.json({ token, user: payload });
};

export const register = async (req: Request, res: Response): Promise<void> => {
  const parsed = registerSchema.safeParse(req.body);

  if (!parsed.success) {
    throw AppError.badRequest(parsed.error.issues[0]?.message || "Invalid input");
  }

  const { email, password, username, handler } = parsed.data;

  const [existingEmail, existingHandler] = await Promise.all([
    prisma.user.findUnique({ where: { email } }),
    prisma.user.findUnique({ where: { handler } }),
  ]);

  if (existingEmail) {
    throw AppError.conflict("Email already in use");
  }

  if (existingHandler) {
    throw AppError.conflict("Handle already taken");
  }

  const hashed = await bcrypt.hash(password, 10);
  await prisma.user.create({
    data: { email, username, password: hashed, handler },
  });

  res.status(201).json({ success: true });
};

export const getUser = async (req: Request, res: Response): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: {
      id: true,
      username: true,
      email: true,
      avatar: true,
      handler: true,
      about: true,
      banner: true,
      avatarPublicId: true,
      bannerPublicId: true,
    },
  });

  if (!user) {
    throw AppError.notFound("User not found");
  }

  res.json(user);
};
