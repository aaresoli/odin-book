import "dotenv/config";
import type { MediaType } from "@prisma/client";
import { getCloudinaryCredentials } from "../src/config/cloudinary.js";
import prisma from "../src/db/prisma.js";
import { canDestroy, destroyAssets, postMediaTargets, type DestroyTarget } from "../src/lib/media.js";

/**
 * Permanently deletes a user. Every row they own (posts and their reply
 * subtrees, interactions, follows, notifications, messages, mutes, blocks,
 * reports) is removed by ON DELETE CASCADE; post counters are corrected by the
 * counter triggers. Cloudinary assets (post media, avatar, banner) are
 * destroyed afterwards, best-effort, when Cloudinary is configured; only assets
 * under the uploader's own prefix, as in the app.
 *
 * Usage: npm run delete:user -- <handle> [--dry-run]
 */
async function deleteUserByHandler(rawHandle: string, dryRun: boolean) {
  const handler = rawHandle.replace(/^@+/, "");
  // `handler` is citext: lookup is case-insensitive.
  const user = await prisma.user.findUnique({
    where: { handler },
    select: { id: true, handler: true, avatarPublicId: true, bannerPublicId: true },
  });
  if (!user) {
    console.error(`User with handle "${handler}" not found.`);
    process.exitCode = 1;
    return;
  }

  // Media of the user's posts and of every reply in their subtrees (other
  // users' replies are deleted by the parentId cascade too).
  const media = await prisma.$queryRaw<{ urlPublicId: string; type: MediaType; authorId: string }[]>`
    WITH RECURSIVE tree AS (
      SELECT id, "authorId" FROM "Post" WHERE "authorId" = ${user.id}
      UNION
      SELECT p.id, p."authorId" FROM "Post" p JOIN tree t ON p."parentId" = t.id
    )
    SELECT m."urlPublicId", m."type"::text AS type, t."authorId"
    FROM "Media" m JOIN tree t ON m."postId" = t.id
    WHERE m."urlPublicId" IS NOT NULL`;

  const assets: DestroyTarget[] = [
    ...media.flatMap((m) => postMediaTargets([m], m.authorId)),
    ...[user.avatarPublicId, user.bannerPublicId].flatMap((publicId) =>
      publicId && canDestroy(publicId, user.id, true) ? [{ publicId, resourceType: "image" as const }] : [],
    ),
  ];

  if (dryRun) {
    console.log(`[dry-run] Would delete @${user.handler} (${user.id}) and ${assets.length} asset(s).`);
    return;
  }

  await prisma.user.delete({ where: { id: user.id } });
  console.log(`User "@${user.handler}" deleted.`);

  if (!getCloudinaryCredentials()) {
    if (assets.length > 0) console.warn(`Cloudinary not configured; ${assets.length} asset(s) left.`);
    return;
  }
  // One at a time: an account can have thousands of assets. Failures are logged.
  for (const asset of assets) await destroyAssets([asset]);
}

const args = process.argv.slice(2);
const handle = args.find((arg) => !arg.startsWith("--"));
if (!handle) {
  console.error("Usage: tsx scripts/delete-user-by-handler.ts <handle> [--dry-run]");
  process.exit(1);
}

deleteUserByHandler(handle, args.includes("--dry-run"))
  .catch((error) => {
    console.error("Error deleting user:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
