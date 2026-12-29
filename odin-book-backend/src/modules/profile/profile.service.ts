/**
 * Profile edit (SEC-03, BE-09, BE-12, D2): validated fields, server-built image URLs from
 * owner-prefixed public ids, current ids read from the DB, old assets destroyed in the
 * background only after the update committed. Returns the public `AuthUser` (never the password hash or public ids).
 */
import type { UpdateProfileInput } from "../../../../shared/schemas/users.js";
import type { AuthUser } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import {
  assertOwnedPublicId,
  canDestroy,
  deliveryUrl,
  destroyAssetsInBackground,
  type DestroyTarget,
} from "../../lib/media.js";

const authUserSelect = {
  id: true,
  email: true,
  username: true,
  handler: true,
  avatar: true,
  banner: true,
  about: true,
  createdAt: true,
  isDemo: true,
} as const;

type ImageField = "avatar" | "banner";

export async function updateProfile(userId: string, input: UpdateProfileInput): Promise<AuthUser> {
  const data: {
    username?: string;
    about?: string | null;
    avatar?: string | null;
    avatarPublicId?: string | null;
    banner?: string | null;
    bannerPublicId?: string | null;
  } = {};
  if (input.username !== undefined) data.username = input.username;
  if (input.about !== undefined) data.about = input.about ? input.about : null;

  const images: Array<[ImageField, string | null | undefined]> = [
    ["avatar", input.avatarPublicId],
    ["banner", input.bannerPublicId],
  ];
  for (const [field, publicId] of images) {
    if (publicId === undefined) continue;
    if (publicId === null) {
      data[field] = null;
      data[`${field}PublicId`] = null;
    } else {
      assertOwnedPublicId(publicId, userId, field);
      data[field] = deliveryUrl(publicId, "image");
      data[`${field}PublicId`] = publicId;
    }
  }

  const { user, replaced } = await prisma.$transaction(async (tx) => {
    const current = await tx.user.findUnique({
      where: { id: userId },
      select: { avatarPublicId: true, bannerPublicId: true },
    });
    if (!current) throw AppError.notFound("User not found");
    const updated = await tx.user.update({ where: { id: userId }, data, select: authUserSelect });
    const old: string[] = [];
    for (const [field] of images) {
      const key = `${field}PublicId` as const;
      const previous = current[key];
      if (key in data && previous && previous !== data[key]) old.push(previous);
    }
    return { user: updated, replaced: old };
  });

  const targets: DestroyTarget[] = replaced
    .filter((publicId) => canDestroy(publicId, userId, true))
    .map((publicId) => ({ publicId, resourceType: "image" }));
  destroyAssetsInBackground(targets);

  return { ...user, createdAt: user.createdAt.toISOString() };
}
