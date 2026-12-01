import "dotenv/config";
import prisma from "../src/db/prisma.js";

/**
 * Soft-deletes every live post (including replies) authored by a user (D3):
 * posts disappear everywhere, other users' replies survive, counters are
 * corrected by the triggers, and notifications about those posts are removed.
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
      select: { id: true },
    });
    const ids = posts.map((p) => p.id);
    const [result] = await prisma.$transaction([
      prisma.post.updateMany({ where: { id: { in: ids } }, data: { deletedAt: new Date() } }),
      prisma.notification.deleteMany({ where: { postId: { in: ids } } }),
    ]);
    console.log(`Soft-deleted ${result.count} posts from ${handler}`);
  } catch (error) {
    console.error("Error:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void deleteAllPosts();
