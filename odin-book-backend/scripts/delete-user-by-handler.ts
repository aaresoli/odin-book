import "dotenv/config";
import cloudinary from "../src/config/cloudinary.js";
import prisma from "../src/db/prisma.js";

/**
 * Permanently deletes a user. Every row they own (posts and their reply
 * subtrees, interactions, follows, notifications, messages, mutes, blocks,
 * reports) is removed by ON DELETE CASCADE; post counters are corrected by the
 * counter triggers. Cloudinary assets (post media, avatar, banner) are
 * destroyed afterwards, best-effort, when Cloudinary is configured.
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
  const media = await prisma.$queryRaw<{ urlPublicId: string; type: string }[]>`
    WITH RECURSIVE tree AS (
      SELECT id FROM "Post" WHERE "authorId" = ${user.id}
      UNION
      SELECT p.id FROM "Post" p JOIN tree t ON p."parentId" = t.id
    )
    SELECT m."urlPublicId", m."type"::text AS type
    FROM "Media" m JOIN tree t ON m."postId" = t.id
    WHERE m."urlPublicId" IS NOT NULL`;

  const assets = [
    ...media.map((m) => ({
      publicId: m.urlPublicId,
      resourceType: m.type === "VIDEO" ? "video" : "image",
    })),
    ...[user.avatarPublicId, user.bannerPublicId]
      .filter((id): id is string => Boolean(id))
      .map((publicId) => ({ publicId, resourceType: "image" })),
  ];

  if (dryRun) {
    console.log(`[dry-run] Would delete @${user.handler} (${user.id}) and ${assets.length} asset(s).`);
    return;
  }

  await prisma.user.delete({ where: { id: user.id } });
  console.log(`User "@${user.handler}" deleted.`);

  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    if (assets.length > 0) console.warn(`Cloudinary not configured; ${assets.length} asset(s) left.`);
    return;
  }
  for (const asset of assets) {
    try {
      await cloudinary.uploader.destroy(asset.publicId, { resource_type: asset.resourceType });
    } catch (error) {
      console.warn(`Failed to destroy asset ${asset.publicId}:`, error);
    }
  }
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
