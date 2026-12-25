import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const screenshotDir = path.join(rootDir, "docs", "screenshots");
const ogImagePath = path.join(
  rootDir,
  "odin-book-frontend",
  "public",
  "og-image.png",
);
const previewUrl = "http://127.0.0.1:4173";
const apiUrl = "http://127.0.0.1:4300";
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const showcaseNow = Date.parse("2026-08-15T12:00:00.000Z");
const showcaseEnv = {
  ...process.env,
  VITE_API_URL: apiUrl,
  VITE_TOKEN: "odin_book_token",
};

const demoUser = {
  id: "demo-user",
  email: "demo@example.com",
  username: "Demo User",
  handler: "demo",
  avatar: null,
};

const people = [
  {
    id: "freya-user",
    username: "Freya North",
    handler: "freya",
    avatar: null,
    followers: [],
    following: [],
    _count: { followers: 284, following: 91 },
  },
  {
    id: "atlas-user",
    username: "Atlas Dev",
    handler: "atlas",
    avatar: null,
    followers: [],
    following: [],
    _count: { followers: 517, following: 143 },
  },
  {
    id: "maya-user",
    username: "Maya Chen",
    handler: "mayamakes",
    avatar: null,
    followers: [],
    following: [],
    _count: { followers: 196, following: 72 },
  },
];

const timestamp = (minutesAgo) =>
  new Date(showcaseNow - minutesAgo * 60_000).toISOString();

const makePost = ({
  id,
  author,
  content,
  minutesAgo,
  counts,
  quotedPost = null,
  viewCount,
  parentId = null,
}) => ({
  id,
  content,
  authorId: author.id,
  author,
  parentId,
  quotedPostId: quotedPost?.id ?? null,
  quotedPost,
  media: [],
  likes: id === "showcase-1" ? [{ userId: demoUser.id }] : [],
  reposts: [],
  bookmarks: [],
  _count: counts,
  createdAt: timestamp(minutesAgo),
  updatedAt: timestamp(minutesAgo),
  ...(viewCount === undefined ? {} : { viewCount }),
});

const quotedPost = makePost({
  id: "quoted-1",
  author: people[1],
  content: "A good community turns unfinished thoughts into better questions.",
  minutesAgo: 185,
  counts: { likes: 19, replies: 3, reposts: 4, bookmarks: 7 },
});

const featuredPost = makePost({
  id: "showcase-1",
  author: demoUser,
  content:
    "Odin Book started as a small experiment: what if sharing progress felt as natural as sharing the finished work? #buildinpublic",
  minutesAgo: 18,
  counts: { likes: 42, replies: 8, reposts: 11, bookmarks: 16 },
  viewCount: 1284,
});

const posts = [
  featuredPost,
  makePost({
    id: "showcase-2",
    author: people[0],
    content:
      "The best product notes are tiny stories: what surprised us, what changed, and what we will try next.",
    minutesAgo: 47,
    counts: { likes: 31, replies: 5, reposts: 7, bookmarks: 12 },
    quotedPost,
  }),
  makePost({
    id: "showcase-3",
    author: people[2],
    content:
      "Today’s reminder: polish is not adding more. It is making every existing choice feel intentional. ✨",
    minutesAgo: 92,
    counts: { likes: 58, replies: 6, reposts: 14, bookmarks: 23 },
  }),
];

const replies = [
  makePost({
    id: "reply-1",
    author: people[0],
    content: "That is exactly why sharing the messy middle matters.",
    minutesAgo: 12,
    counts: { likes: 9, replies: 1, reposts: 2, bookmarks: 3 },
    parentId: featuredPost.id,
  }),
  makePost({
    id: "reply-2",
    author: people[1],
    content: "Small updates compound into a surprisingly useful record.",
    minutesAgo: 7,
    counts: { likes: 6, replies: 0, reposts: 1, bookmarks: 2 },
    parentId: featuredPost.id,
  }),
];

const conversationMessage = {
  id: "message-1",
  content: "The new identity feels like its own product now.",
  senderId: people[0].id,
  recipientId: demoUser.id,
  createdAt: timestamp(4),
  isRead: false,
  sender: people[0],
  recipient: demoUser,
};

const json = (route, body, status = 200) =>
  route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });

const installShowcaseApi = async (page) => {
  await page.addInitScript((fixedNow) => {
    const NativeDate = Date;
    class ShowcaseDate extends NativeDate {
      constructor(...args) {
        if (args.length === 0) super(fixedNow);
        else super(...args);
      }

      static now() {
        return fixedNow;
      }
    }
    window.Date = ShowcaseDate;
    localStorage.setItem("odin_book_token", "showcase-token");
    window.EventSource = class {
      addEventListener() {}
      close() {}
    };
  }, showcaseNow);

  await page.route(`${apiUrl}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const { pathname } = url;

    if (pathname === "/api/auth/verify-token") {
      return json(route, demoUser);
    }
    if (pathname === "/api/user/notifications") {
      return json(route, { notifications: [], allRead: true });
    }
    if (pathname === "/api/user/suggested") {
      return json(route, { users: people, nextCursor: null });
    }
    if (pathname === "/api/messages/conversations") {
      return json(route, {
        conversations: [
          {
            user: people[0],
            lastMessage: conversationMessage,
            unreadCount: 1,
          },
        ],
      });
    }
    if (pathname === `/api/messages/${people[0].id}/read`) {
      return json(route, { ok: true });
    }
    if (pathname === `/api/messages/${people[0].id}`) {
      return json(route, {
        messages: [conversationMessage],
        nextCursor: null,
      });
    }
    if (pathname === "/api/post/trends") {
      return json(route, {
        topics: [
          { tag: "buildinpublic", count: 128 },
          { tag: "designsystems", count: 84 },
          { tag: "typescript", count: 67 },
        ],
      });
    }
    if (pathname === `/api/post/${featuredPost.id}`) {
      return json(route, featuredPost);
    }
    if (pathname === `/api/post/${featuredPost.id}/replies`) {
      return json(route, { posts: replies, nextCursor: null });
    }
    if (pathname === `/api/post/${featuredPost.id}/view`) {
      return json(route, { ok: true });
    }
    if (pathname === "/api/post" && request.method() === "GET") {
      return json(route, {
        posts,
        nextCursor: null,
        feedType: url.searchParams.get("feedType") ?? "for-you",
      });
    }

    return json(route, { message: `No showcase response for ${pathname}` }, 404);
  });
};

const waitForPreview = async () => {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(previewUrl);
      if (response.ok) return;
    } catch {
      // Preview is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Timed out waiting for the frontend preview server.");
};

mkdirSync(screenshotDir, { recursive: true });

const build = spawnSync(
  npmCommand,
  ["-w", "@odin-book/frontend", "run", "build"],
  { cwd: rootDir, env: showcaseEnv, stdio: "inherit" },
);
if (build.status !== 0) process.exit(build.status ?? 1);

const preview = spawn(
  npmCommand,
  [
    "-w",
    "@odin-book/frontend",
    "run",
    "preview",
    "--",
    "--host",
    "127.0.0.1",
    "--port",
    "4173",
  ],
  {
    cwd: rootDir,
    detached: process.platform !== "win32",
    env: showcaseEnv,
    stdio: "ignore",
  },
);

let browser;
try {
  await waitForPreview();
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
  });
  const context = await browser.newContext({
    colorScheme: "dark",
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  await installShowcaseApi(page);

  await page.goto(`${previewUrl}/home`);
  await page.getByText("Odin Book started as a small experiment").waitFor();
  await page.getByText("#buildinpublic", { exact: true }).last().waitFor();
  await page.screenshot({
    path: path.join(screenshotDir, "home-feed.png"),
    animations: "disabled",
  });

  await page.goto(`${previewUrl}/demo/status/${featuredPost.id}`);
  await page.getByText("Small updates compound").waitFor();
  await page.getByText("#buildinpublic", { exact: true }).last().waitFor();
  await page.screenshot({
    path: path.join(screenshotDir, "post-thread.png"),
    animations: "disabled",
  });

  await page.setViewportSize({ width: 1280, height: 670 });
  await page.goto(`${previewUrl}/home`);
  await page.getByText("Odin Book started as a small experiment").waitFor();
  await page.getByText("#buildinpublic", { exact: true }).last().waitFor();
  await page.screenshot({ path: ogImagePath, animations: "disabled" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${previewUrl}/messages`);
  const conversationList = page.getByRole("region", {
    name: "Conversation list",
  });
  await conversationList.waitFor();
  if (await page.getByLabel("Message text").isVisible()) {
    throw new Error("The mobile message thread opened before user selection.");
  }
  await page
    .getByRole("button", { name: `Open conversation with ${people[0].username}` })
    .click();
  await page.getByLabel("Message text").waitFor();
  await page.getByRole("button", { name: "Back to conversations" }).click();
  await conversationList.waitFor();

  await context.close();
  console.log("Updated README screenshots and frontend social preview.");
} catch (error) {
  if (String(error).includes("Executable doesn't exist")) {
    console.error(
      "Chromium is not installed. Run `npm -w odin-book-e2e exec playwright install chromium` or set PLAYWRIGHT_CHROMIUM_EXECUTABLE.",
    );
  }
  throw error;
} finally {
  await browser?.close();
  if (preview.pid) {
    try {
      if (process.platform === "win32") preview.kill("SIGTERM");
      else process.kill(-preview.pid, "SIGTERM");
    } catch {
      // The preview may already have exited.
    }
  }
}
