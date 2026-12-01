import prisma from "../../src/db/prisma.js";

let seq = 0;

/** Minimal user row (no password hashing; not for login tests). */
export const makeUser = async (handler?: string, email?: string) => {
  seq += 1;
  const tag = `${seq}_${Date.now().toString(36)}`;
  return prisma.user.create({
    data: {
      email: email ?? `f${tag}@example.com`,
      username: `Fixture ${seq}`,
      handler: handler ?? `f_${tag}`.slice(0, 15),
      password: "x",
    },
  });
};

export const makePost = (
  authorId: string,
  data: { content?: string | null; parentId?: string; quotedPostId?: string; createdAt?: Date; id?: string } = {},
) =>
  prisma.post.create({
    data: { authorId, content: data.content === undefined ? "hello" : data.content, ...data },
  });

export const counters = async (postId: string) => {
  const post = await prisma.post.findUniqueOrThrow({
    where: { id: postId },
    select: {
      likeCount: true,
      repostCount: true,
      replyCount: true,
      bookmarkCount: true,
      quoteCount: true,
    },
  });
  return post;
};
