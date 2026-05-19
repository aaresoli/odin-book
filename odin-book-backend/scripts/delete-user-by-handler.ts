import prisma from "../src/db/prisma.js";

async function deleteUserByHandler(handler: string) {
  const cleaned = handler.replace(/^@+/, "");
  try {
    const user = await prisma.user.findUnique({ where: { handler: cleaned } });
    if (!user) {
      console.error(`User with handle "${cleaned}" not found.`);
      return;
    }

    await prisma.$transaction([
      prisma.post.deleteMany({ where: { authorId: user.id } }),
      prisma.follows.deleteMany({
        where: { OR: [{ followerId: user.id }, { followingId: user.id }] },
      }),
      prisma.like.deleteMany({ where: { userId: user.id } }),
      prisma.repost.deleteMany({ where: { userId: user.id } }),
      prisma.bookmark.deleteMany({ where: { userId: user.id } }),
      prisma.notification.deleteMany({ where: { userId: user.id } }),
      prisma.user.delete({ where: { id: user.id } }),
    ]);

    console.log(`User "${cleaned}" deleted.`);
  } catch (error) {
    console.error("Error deleting user:", error);
  } finally {
    await prisma.$disconnect();
  }
}

const handler = process.argv[2];
if (!handler) {
  console.error("Usage: tsx scripts/delete-user-by-handler.ts <handler>");
  process.exit(1);
}

void deleteUserByHandler(handler);
