import "dotenv/config";
import { faker } from "@faker-js/faker";
import bcrypt from "bcrypt";
import prisma from "../src/db/prisma.js";
import { createNotifications, type NotificationInput } from "../src/modules/notifications/notify.js";

/**
 * Destructive demo seed: wipes every table, then creates a realistic dataset.
 * Post counters and hashtags come from database triggers.
 *
 * Refuses to run when NODE_ENV=production unless `--force` is passed (OPS-12).
 */
const describeTarget = (): string => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return `${url.hostname}:${url.port || "5432"}${url.pathname}`;
  } catch {
    return "(DATABASE_URL not set or invalid)";
  }
};

const guardEnvironment = () => {
  const force = process.argv.includes("--force");
  console.log(`Seed target: ${describeTarget()} (NODE_ENV=${process.env.NODE_ENV ?? "unset"})`);
  if (process.env.NODE_ENV === "production" && !force) {
    console.error(
      "Refusing to seed: NODE_ENV=production and the seed deletes ALL data. " +
        "Re-run with --force if you really mean it.",
    );
    process.exit(1);
  }
};

const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "123456789";
const DEMO_HANDLE = "demo";

const SAMPLE_AVATARS = [
  "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1531427186611-ecfd6d936c79?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1521119989659-a83eee488004?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1502685104226-ee32379fefbe?w=400&h=400&fit=crop",
];

const SAMPLE_BANNERS = [
  "https://images.unsplash.com/photo-1506318137071-a8e063b4bec0?w=1500&h=500&fit=crop",
  "https://images.unsplash.com/photo-1518972559570-7cc1309f3229?w=1500&h=500&fit=crop",
  "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1500&h=500&fit=crop",
  "https://images.unsplash.com/photo-1497436072909-60f360e1d4b1?w=1500&h=500&fit=crop",
];

const SAMPLE_POST_IMAGES = [
  "https://images.unsplash.com/photo-1518837695005-2083093ee35b?w=900&h=600&fit=crop",
  "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=900&h=600&fit=crop",
  "https://images.unsplash.com/photo-1503602642458-232111445657?w=900&h=600&fit=crop",
  "https://images.unsplash.com/photo-1517059224940-d4af9eec41b7?w=900&h=600&fit=crop",
  "https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?w=900&h=600&fit=crop",
  "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?w=900&h=600&fit=crop",
];

const TOPICS = [
  "TypeScript",
  "React",
  "Postgres",
  "Tailwind",
  "Vercel",
  "OpenSource",
  "WebDev",
  "Indiehackers",
  "Prisma",
  "JavaScript",
];

const POST_TEMPLATES = [
  (topic: string) => `Just shipped a tiny experiment with #${topic} — fewer lines, fewer headaches. Anyone else loving this lately?`,
  (topic: string) => `Hot take: #${topic} is the most underrated tool of the decade. Fight me.`,
  (topic: string) => `Spent the weekend rewiring my #${topic} setup. Worth every ounce of yak-shaving.`,
  (topic: string) => `The deeper I get into #${topic}, the more I realize how much I don't know. Humbling.`,
  (topic: string) => `Note to future me: never debug #${topic} at 2am again. (Narrator: he will.)`,
  (topic: string) => `Reading docs for #${topic} like a thriller novel. Plot twists in the API design.`,
  (topic: string) => `If you're not yet using #${topic}, what are you even doing?`,
  () => "Coffee count today: too high. Bug count: still trending higher.",
  () => "Built a thing. Broke a thing. Fixed a thing. Standard Tuesday.",
  () => "Solo dev hours hit different — both the magic and the misery.",
  () => "Found a use case where the boring solution turned out to be the elegant one.",
];

const REPLY_TEMPLATES = [
  "This is exactly what I needed today.",
  "Bookmarking for later, banger of a take.",
  "Counterpoint: have you tried the alternative?",
  "Welcome to the dark side, we have linters.",
  "Saving this for the next time I argue with my team.",
];

const randomFrom = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

const ensureUser = async (input: {
  email: string;
  username: string;
  handler: string;
  password: string;
  about?: string;
  avatar?: string;
  banner?: string;
}) => {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) return existing;

  const hashed = await bcrypt.hash(input.password, 10);
  return prisma.user.create({
    data: {
      email: input.email,
      username: input.username,
      handler: input.handler,
      password: hashed,
      about: input.about,
      avatar: input.avatar,
      banner: input.banner,
    },
  });
};

const IMAGE_ALTS = [
  "Ocean waves breaking on a rocky shore",
  "Over-ear headphones on a yellow background",
  "Minimal desk setup with a laptop and a plant",
  "City skyline at dusk with lights coming on",
  "Vintage car parked on an empty street",
  "Laptop with code on screen next to a coffee mug",
];

const QUOTE_TEMPLATES = [
  "This. 100% this.",
  "Adding to my reading list.",
  "Strong agree, with one caveat: tests.",
  "Saving this thread for the team.",
];

/** A random date between `from` and now. */
const dateAfter = (from: Date): Date => faker.date.between({ from, to: new Date() });

const main = async () => {
  guardEnvironment();
  console.log("Seeding database...");

  // Wipe (FKs cascade from User/Post, but be explicit).
  await prisma.report.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.message.deleteMany();
  await prisma.mute.deleteMany();
  await prisma.block.deleteMany();
  await prisma.bookmark.deleteMany();
  await prisma.repost.deleteMany();
  await prisma.like.deleteMany();
  await prisma.media.deleteMany();
  await prisma.postHashtag.deleteMany();
  await prisma.post.deleteMany();
  await prisma.follows.deleteMany();
  await prisma.user.deleteMany();

  const demoUser = await ensureUser({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    username: "Demo Account",
    handler: DEMO_HANDLE,
    about: "Welcome to Odin Book — say hi, look around, post something. This is the demo account.",
    avatar: SAMPLE_AVATARS[0],
    banner: SAMPLE_BANNERS[0],
  });
  console.log(`✓ Demo user (${DEMO_EMAIL} / ${DEMO_PASSWORD})`);

  const users = [demoUser];
  for (let i = 0; i < 24; i += 1) {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const username = `${firstName} ${lastName}`;
    const handler = faker.internet
      .username({ firstName, lastName })
      .replace(/[^a-zA-Z0-9_]/g, "")
      .slice(0, 14)
      .toLowerCase();

    const user = await ensureUser({
      email: faker.internet.email({ firstName, lastName }).toLowerCase(),
      password: "password123",
      username,
      handler: handler || `user${i}`,
      about: faker.person.bio(),
      avatar: SAMPLE_AVATARS[i % SAMPLE_AVATARS.length],
      banner: SAMPLE_BANNERS[i % SAMPLE_BANNERS.length],
    });
    users.push(user);
  }
  console.log(`✓ ${users.length} users`);

  // Follow graph: demo follows ~10 people, others follow demo
  const others = users.filter((u) => u.id !== demoUser.id);
  const demoFollows = others.slice(0, 12);
  await prisma.follows.createMany({
    data: demoFollows.map((u) => ({
      followerId: demoUser.id,
      followingId: u.id,
      createdAt: faker.date.recent({ days: 60 }),
    })),
    skipDuplicates: true,
  });

  await prisma.follows.createMany({
    data: others.slice(0, 18).map((u) => ({
      followerId: u.id,
      followingId: demoUser.id,
      createdAt: faker.date.recent({ days: 60 }),
    })),
    skipDuplicates: true,
  });

  // Misc follows between users
  for (const user of users) {
    const sampleCount = faker.number.int({ min: 3, max: 8 });
    const targets = faker.helpers.arrayElements(
      users.filter((u) => u.id !== user.id),
      sampleCount,
    );
    await prisma.follows.createMany({
      data: targets.map((target) => ({
        followerId: user.id,
        followingId: target.id,
        createdAt: faker.date.recent({ days: 60 }),
      })),
      skipDuplicates: true,
    });
  }
  console.log("✓ Follow graph");

  const posts = [];
  for (let i = 0; i < 220; i += 1) {
    const author = users[i % users.length];
    const topic = randomFrom(TOPICS);
    const template = randomFrom(POST_TEMPLATES);
    const content = template(topic);
    const hasMedia = Math.random() < 0.18;

    const mention =
      Math.random() < 0.15
        ? ` cc @${randomFrom(users.filter((u) => u.id !== author.id)).handler}`
        : "";

    const post = await prisma.post.create({
      data: {
        content: `${content}${mention}`,
        authorId: author.id,
        createdAt: faker.date.recent({ days: 14 }),
        ...(hasMedia
          ? {
              media: {
                create: [
                  (() => {
                    const index = Math.floor(Math.random() * SAMPLE_POST_IMAGES.length);
                    return {
                      url: SAMPLE_POST_IMAGES[index],
                      type: "IMAGE" as const,
                      alt: IMAGE_ALTS[index],
                      width: 900,
                      height: 600,
                    };
                  })(),
                ],
              },
            }
          : {}),
      },
    });
    posts.push(post);
  }
  console.log(`✓ ${posts.length} posts`);

  const notifications: NotificationInput[] = [];
  const handleToUserId = new Map(users.map((u) => [u.handler.toLowerCase(), u.id]));
  for (const post of posts) {
    for (const match of post.content?.matchAll(/@([A-Za-z0-9_]{2,15})/g) ?? []) {
      const mentionedId = handleToUserId.get(match[1].toLowerCase());
      if (mentionedId) {
        notifications.push({
          type: "MENTION",
          recipientId: mentionedId,
          actorId: post.authorId,
          postId: post.id,
          content: "mentioned you in a post",
        });
      }
    }
  }

  // Replies
  let replyCount = 0;
  for (let i = 0; i < 90; i += 1) {
    const parent = randomFrom(posts);
    const author = randomFrom(users);
    if (author.id === parent.authorId) continue;
    const reply = await prisma.post.create({
      data: {
        content: randomFrom(REPLY_TEMPLATES),
        authorId: author.id,
        parentId: parent.id,
        createdAt: dateAfter(parent.createdAt),
      },
    });
    notifications.push({
      type: "REPLY",
      recipientId: parent.authorId,
      actorId: author.id,
      postId: reply.id,
      content: "replied to your post",
    });
    replyCount += 1;
  }
  console.log(`✓ ${replyCount} replies`);

  // Quotes
  for (let i = 0; i < 15; i += 1) {
    const quoted = randomFrom(posts);
    const author = randomFrom(users.filter((u) => u.id !== quoted.authorId));
    const quote = await prisma.post.create({
      data: {
        content: randomFrom(QUOTE_TEMPLATES),
        authorId: author.id,
        quotedPostId: quoted.id,
        createdAt: dateAfter(quoted.createdAt),
      },
    });
    notifications.push({
      type: "QUOTE",
      recipientId: quoted.authorId,
      actorId: author.id,
      postId: quote.id,
      content: "quoted your post",
    });
  }
  console.log("✓ quotes");

  // Likes / reposts / bookmarks
  for (const post of posts) {
    const likers = faker.helpers.arrayElements(users, faker.number.int({ min: 0, max: 12 }));
    await prisma.like.createMany({
      data: likers.map((u) => ({ userId: u.id, postId: post.id, createdAt: dateAfter(post.createdAt) })),
      skipDuplicates: true,
    });
    for (const liker of likers) {
      notifications.push({
        type: "LIKE",
        recipientId: post.authorId,
        actorId: liker.id,
        postId: post.id,
        content: "liked your post",
      });
    }

    if (Math.random() < 0.35) {
      const reposters = faker.helpers.arrayElements(users, faker.number.int({ min: 1, max: 4 }));
      await prisma.repost.createMany({
        data: reposters.map((u) => ({ userId: u.id, postId: post.id, createdAt: dateAfter(post.createdAt) })),
        skipDuplicates: true,
      });
    }

    if (Math.random() < 0.25) {
      const bookmarkers = faker.helpers.arrayElements(users, faker.number.int({ min: 1, max: 3 }));
      await prisma.bookmark.createMany({
        data: bookmarkers.map((u) => ({ userId: u.id, postId: post.id, createdAt: dateAfter(post.createdAt) })),
        skipDuplicates: true,
      });
    }
  }
  console.log("✓ interactions");

  // Notifications for the demo account (deduped, block/mute aware).
  const follows = await prisma.follows.findMany({ where: { followingId: demoUser.id } });
  for (const follow of follows) {
    notifications.push({
      type: "FOLLOW",
      recipientId: demoUser.id,
      actorId: follow.followerId,
      content: "followed you",
    });
  }
  const demoNotifications = notifications.filter((n) => n.recipientId === demoUser.id);
  const nameById = new Map(users.map((u) => [u.id, u.username]));
  const createdIds = await createNotifications(
    prisma,
    null,
    demoNotifications.map((n) => ({ ...n, content: `${nameById.get(n.actorId)} ${n.content}` })),
  );
  // Spread notification times over the last week; mark older ones read.
  for (const id of createdIds) {
    const createdAt = faker.date.recent({ days: 7 });
    await prisma.notification.update({
      where: { id },
      data: { createdAt, isRead: createdAt.getTime() < Date.now() - 2 * 24 * 3600 * 1000 },
    });
  }
  console.log(`✓ ${createdIds.length} notifications for the demo account`);

  // Messages: demo <-> a couple of users
  for (const partner of others.slice(0, 3)) {
    for (let i = 0; i < 6; i += 1) {
      const fromDemo = i % 2 === 0;
      await prisma.message.create({
        data: {
          content: faker.lorem.sentence({ min: 4, max: 12 }),
          senderId: fromDemo ? demoUser.id : partner.id,
          recipientId: fromDemo ? partner.id : demoUser.id,
          createdAt: faker.date.recent({ days: 3 }),
          isRead: i < 3,
        },
      });
    }
  }
  console.log("✓ messages");

  console.log("\nSeed complete!");
  console.log(`\nLog in with:\n  email: ${DEMO_EMAIL}\n  password: ${DEMO_PASSWORD}\n`);
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
