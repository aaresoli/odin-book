import "dotenv/config";
import { getCloudinaryCredentials } from "../src/config/cloudinary.js";
import prisma from "../src/db/prisma.js";
import { destroyAssets, postMediaTargets } from "../src/lib/media.js";

/**
 * Soft-deletes every live post (including replies) authored by a user (D3):
 * posts disappear everywhere, other users' replies survive, counters are
 * corrected by the triggers, and notifications about those posts are removed.
 * The user's own uploaded media is destroyed afterwards, best-effort, as when a
 * post is deleted in the app.
 *
 * Usage: npm run delete:posts -- <handle>
 */
async function deleteAllPosts() {
  const handler = process.argv[2]?.replace(/^@+/, "");
  if (!handler) {
    console.error("Usage: tsx scripts/delete-all-posts-from-user.ts <handle>");
    process.exit(1);
  }

  try {
    const user = await prisma.user.findUnique({ where: { handler }, select: { id: true } });
    if (!user) {
      console.error(`User with handle "${handler}" not found.`);
      process.exitCode = 1;
      return;
    }
    const posts = await prisma.post.findMany({
      where: { authorId: user.id, deletedAt: null },
      select: { id: true, media: { select: { urlPublicId: true, type: true } } },
    });
    const ids = posts.map((p) => p.id);
    const [result] = await prisma.$transaction([
      prisma.post.updateMany({ where: { id: { in: ids } }, data: { deletedAt: new Date() } }),
      prisma.notification.deleteMany({ where: { postId: { in: ids } } }),
    ]);
    console.log(`Soft-deleted ${result.count} posts from ${handler}`);

    const assets = postMediaTargets(
      posts.flatMap((p) => p.media),
      user.id,
    );
    if (!getCloudinaryCredentials()) {
      if (assets.length > 0) console.warn(`Cloudinary not configured; ${assets.length} asset(s) left.`);
      return;
    }
    // One at a time: an account can have thousands of assets. Failures are logged.
    for (const asset of assets) await destroyAssets([asset]);
  } catch (error) {
    console.error("Error:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void deleteAllPosts();
