import prisma from "../src/db/prisma.js";

async function deleteAllPosts() {
  const handler = process.argv[2]?.replace(/^@+/, "");
  if (!handler) {
    console.error("Usage: tsx scripts/delete-all-posts-from-user.ts <handler>");
    process.exit(1);
  }

  try {
    const result = await prisma.post.deleteMany({ where: { author: { handler } } });
    console.log(`Deleted ${result.count} posts from ${handler}`);
  } catch (error) {
    console.error("Error:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void deleteAllPosts();
