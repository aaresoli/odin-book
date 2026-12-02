import "dotenv/config";
import { faker } from "@faker-js/faker";
import bcrypt from "bcrypt";
import type { NotificationType, Prisma } from "@prisma/client";
import prisma from "../src/db/prisma.js";

/**
 * Destructive showcase seed: wipes every table, then creates a deterministic demo dataset
 * (hand-written personas, posts, a reply thread, quotes, reposts, trending hashtags, DMs and
 * notifications of every type for the demo account).
 *
 * - Deterministic: the content and structure come from a seeded RNG (`SEED`), and every
 *   timestamp is an offset from the moment the seed runs, so "12m ago" stays fresh.
 * - Post counters and hashtags come from database triggers; notifications are derived from
 *   the rows they describe (likes, reposts, replies, quotes, mentions, follows).
 * - Refuses to run when NODE_ENV=production unless `--force` is passed (OPS-12).
 *
 * Logins: demo@example.com / 123456789 (the read-only demo account, `isDemo`), and every
 * persona as `<handle>@example.com` / password123 (full access, e.g. maya_codes@example.com).
 */

const SEED = 20261201;
const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "123456789";
const PERSONA_PASSWORD = "password123";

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

// ---- Media (Unsplash: allowed by the SPA's CSP `img-src`) ----------------------------------

const unsplash = (id: string, w: number, h: number) =>
  `https://images.unsplash.com/photo-${id}?w=${w}&h=${h}&fit=crop&auto=format&q=80`;
const avatar = (id: string) => unsplash(id, 400, 400);
const banner = (id: string) => unsplash(id, 1500, 500);

type SeedImage = { url: string; alt: string; width: number; height: number };
const image = (id: string, alt: string): SeedImage => ({ url: unsplash(id, 1200, 800), alt, width: 1200, height: 800 });

const IMAGES = {
  tablet: image("1558655146-9f40138edfeb", "Hand sketching an interface on a drawing tablet with a stylus"),
  darkDesk: image("1484417894907-623942c8ee29", "Laptop showing code on a dark desk at night"),
  cafe: image("1501504905252-473c47e087f8", "Open notebook, laptop and coffee cup on a café table"),
  dolomites: image("1493246507139-91e8fad9978e", "Mountain lake reflecting snow-capped peaks at sunset"),
  latte: image("1495474472287-4d71bcdd2085", "Two cups of latte art held over a wooden table"),
  offsite: image("1519389950473-47ba0277781c", "Team working on laptops around a shared wooden table"),
  editor: image("1488590528505-98d2b5aba04b", "Code editor with syntax-highlighted JavaScript on a laptop"),
  imac: image("1517059224940-d4af9eec41b7", "Minimal desk with an iMac and a potted plant"),
  retro: image("1550745165-9bc0b252726f", "Retro computer and keyboard lit with pink and blue lights"),
  canyon: image("1500530855697-b586d89ba3ee", "Empty road winding through red canyon cliffs"),
  forest: image("1441974231531-c6227db76b6e", "Sunlit path through a dense green forest"),
  coast: image("1507525428034-b723cf961d3e", "Calm beach with waves rolling in at sunrise"),
} satisfies Record<string, SeedImage>;

// ---- People --------------------------------------------------------------------------------

type Persona = { handle: string; name: string; about: string; avatar: string; banner: string };

const DEMO: Persona = {
  handle: "demo",
  name: "Demo Account",
  about: "Kicking the tires on Odin Book, a portfolio social network. Say hi!",
  avatar: avatar("1535713875002-d1d0cf377fde"),
  banner: banner("1464822759023-fed622ff2c3b"),
};

const PERSONAS: Persona[] = [
  {
    handle: "maya_codes",
    name: "Maya Chen",
    about: "Frontend engineer. Design systems, accessibility and too many side projects.",
    avatar: avatar("1494790108377-be9c29b29330"),
    banner: banner("1513475382585-d06e58bcb0e0"),
  },
  {
    handle: "leo_builds",
    name: "Leo Okafor",
    about: "Indie hacker shipping tiny SaaS products in public. Week 6 and counting.",
    avatar: avatar("1521119989659-a83eee488004"),
    banner: banner("1531297484001-80022131f5a1"),
  },
  {
    handle: "priya_sql",
    name: "Priya Raman",
    about: "Postgres whisperer. Query plans are my love language.",
    avatar: avatar("1502685104226-ee32379fefbe"),
    banner: banner("1544383835-bda2bc66a55d"),
  },
  {
    handle: "sam_rivera",
    name: "Sam Rivera",
    about: "Staff engineer at a payments startup. Distributed systems and strong coffee.",
    avatar: avatar("1507003211169-0a1dd7228f2d"),
    banner: banner("1506905925346-21bda4d32df4"),
  },
  {
    handle: "elena_docs",
    name: "Elena Vasquez",
    about: "Developer advocate. Writing docs people actually read.",
    avatar: avatar("1580489944761-15a19d654956"),
    banner: banner("1470071459604-3b5ec3a7fe05"),
  },
  {
    handle: "marcus_t",
    name: "Marcus Thompson",
    about: "Backend developer. Redis, queues and other boring technology.",
    avatar: avatar("1500648767791-00dcc994a43e"),
    banner: banner("1515879218367-8466d910aaa4"),
  },
  {
    handle: "jonas_b",
    name: "Jonas Becker",
    about: "Rust and TypeScript. Strong opinions about build tools, loosely held.",
    avatar: avatar("1599566150163-29194dcaad36"),
    banner: banner("1542831371-29b0f74f9713"),
  },
  {
    handle: "ada_designs",
    name: "Ada Lindqvist",
    about: "Product designer. Typography nerd. Making interfaces calmer.",
    avatar: avatar("1438761681033-6461ffad8d80"),
    banner: banner("1472214103451-9374bd1c798e"),
  },
  {
    handle: "noah_learns",
    name: "Noah Kim",
    about: "CS student learning in public with The Odin Project.",
    avatar: avatar("1539571696357-5a69c17a67c6"),
    banner: banner("1519125323398-675f0ddb6308"),
  },
  {
    handle: "zoe_draws",
    name: "Zoe Martin",
    about: "Illustrator turned UI engineer. Empty states are my canvas.",
    avatar: avatar("1529626455594-4ff0802cfb7e"),
    banner: banner("1500530855697-b586d89ba3ee"),
  },
  {
    handle: "kai_outside",
    name: "Kai Nakamura",
    about: "Mobile developer who would rather be hiking.",
    avatar: avatar("1527980965255-d3b416303d12"),
    banner: banner("1493246507139-91e8fad9978e"),
  },
  {
    handle: "grace_ok",
    name: "Grace Okoye",
    about: "Engineering manager. Parent. Recovering perfectionist.",
    avatar: avatar("1517841905240-472988babdf9"),
    banner: banner("1441974231531-c6227db76b6e"),
  },
  {
    handle: "ravi_js",
    name: "Ravi Patel",
    about: "JavaScript all the way down. Bundle-size hawk.",
    avatar: avatar("1506794778202-cad84cf45f1d"),
    banner: banner("1461749280684-dccba630e2f6"),
  },
  {
    handle: "lena_react",
    name: "Lena Park",
    about: "React developer and conference speaker. Hooks, forms and state machines.",
    avatar: avatar("1534528741775-53994a69daeb"),
    banner: banner("1555066931-4365d14bab8c"),
  },
  {
    handle: "ben_oncall",
    name: "Ben Carter",
    about: "SRE. Pager survivor. Writes runbooks for fun.",
    avatar: avatar("1531427186611-ecfd6d936c79"),
    banner: banner("1504384308090-c894fdcc538d"),
  },
  {
    handle: "hana_s",
    name: "Hana Sato",
    about: "Data engineer and latte artist (amateur, both).",
    avatar: avatar("1573496359142-b8d87734a5a2"),
    banner: banner("1507525428034-b723cf961d3e"),
  },
  {
    handle: "tom_ops",
    name: "Tom Hughes",
    about: "Platform engineering. Graceful shutdowns or bust.",
    avatar: avatar("1552058544-f2b08422138a"),
    banner: banner("1522071820081-009f0129c71c"),
  },
  {
    handle: "sofia_r",
    name: "Sofia Rossi",
    about: "Remote-first team lead. Offsites, whiteboards, async everything.",
    avatar: avatar("1544005313-94ddf0286df2"),
    banner: banner("1519389950473-47ba0277781c"),
  },
  {
    handle: "aisha_oss",
    name: "Aisha Mensah",
    about: "Open-source maintainer. Small libraries, big changelogs.",
    avatar: avatar("1524504388940-b1c1722653e1"),
    banner: banner("1488590528505-98d2b5aba04b"),
  },
];

/** Who the demo account follows (the rest show up under "Who to follow"). */
const DEMO_FOLLOWS = [
  "maya_codes",
  "leo_builds",
  "priya_sql",
  "sam_rivera",
  "elena_docs",
  "marcus_t",
  "jonas_b",
  "ada_designs",
  "noah_learns",
  "zoe_draws",
];

// ---- Time ----------------------------------------------------------------------------------

const NOW = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW - ms);
/** A time between `from` and `to` (default: now), from the seeded RNG. */
const between = (from: Date, to = new Date(NOW - MIN)) =>
  new Date(from.getTime() + faker.number.float({ min: 0.05, max: 1 }) * Math.max(0, to.getTime() - from.getTime()));

/** Engagement decays after posting: most likes/reposts arrive soon after the post. */
const engagedAt = (post: Date) =>
  new Date(post.getTime() + faker.number.float({ min: 0.02, max: 1 }) ** 2 * Math.max(0, NOW - MIN - post.getTime()));

// ---- Hand-written posts --------------------------------------------------------------------

type PostSpec = {
  key: string;
  author: string;
  at: number;
  content: string;
  image?: SeedImage;
  parent?: string;
  quote?: string;
  /** Approximate number of likes (capped by the number of users). */
  likes?: number;
  views?: number;
};

const SHOWCASE: PostSpec[] = [
  // The showcase thread: replies (one nested) + a quote.
  {
    key: "focus",
    author: "maya_codes",
    at: 14 * MIN,
    likes: 17,
    views: 1840,
    image: IMAGES.tablet,
    content:
      "Shipped a proper focus ring across the whole app today. One token, one style, every interactive element. Keyboard users, this one's for you. #a11y #design",
  },
  {
    key: "focus-r1",
    author: "priya_sql",
    at: 11 * MIN,
    parent: "focus",
    likes: 4,
    content: "Night and day. I tabbed through the composer without losing my place once.",
  },
  {
    key: "focus-r2",
    author: "jonas_b",
    at: 10 * MIN,
    parent: "focus",
    likes: 3,
    content: "Did you go with :focus-visible only, or keep a fallback for older Safari?",
  },
  {
    key: "focus-r2a",
    author: "maya_codes",
    at: 8 * MIN,
    parent: "focus-r2",
    likes: 5,
    content: "@jonas_b :focus-visible only. Support is universal now, and it needs zero JavaScript.",
  },
  {
    key: "focus-q1",
    author: "ada_designs",
    at: 9 * MIN,
    quote: "focus",
    likes: 8,
    content: "This is what a design system is for: one decision, applied everywhere. #design",
  },
  {
    key: "focus-r3",
    author: "elena_docs",
    at: 6 * MIN,
    parent: "focus",
    likes: 2,
    content: "Writing this up for the docs. Mind if I borrow the before/after screenshots?",
  },
  {
    key: "focus-r4",
    author: "demo",
    at: 5 * MIN,
    parent: "focus",
    likes: 0,
    content: "Just tried it. The tab order in the sidebar feels perfect.",
  },
  {
    key: "focus-r5",
    author: "noah_learns",
    at: 3 * MIN,
    parent: "focus",
    likes: 1,
    content: "Saving this for my final project. The accessibility checklist is going straight into my README.",
  },

  {
    key: "mrr",
    author: "leo_builds",
    at: 32 * MIN,
    likes: 15,
    image: IMAGES.darkDesk,
    content:
      "Week 6 of building in public: 41 paying customers, $1.2k MRR and one very tired founder. Biggest lesson: ship the boring version first. #buildinpublic #indiedev",
  },
  {
    key: "trgm",
    author: "priya_sql",
    at: 55 * MIN,
    likes: 14,
    content:
      "PSA: if your search runs ILIKE '%term%' on a big table, add a pg_trgm GIN index. Went from 900 ms to 4 ms. #postgres",
  },
  {
    key: "trgm-q",
    author: "sam_rivera",
    at: 45 * MIN,
    quote: "trgm",
    likes: 9,
    content: "Every team rediscovers trigram indexes eventually. Better today than during an incident. #postgres",
  },
  {
    key: "sketch",
    author: "zoe_draws",
    at: 2 * HOUR,
    likes: 11,
    image: IMAGES.cafe,
    content: "Sunday sketch, Monday component. This doodle is now our new empty-state illustration. #design",
  },
  {
    key: "redis-down",
    author: "marcus_t",
    at: 2.7 * HOUR,
    likes: 12,
    content:
      "Redis went down for 30 seconds in staging today and… nothing happened. Rate limits failed open, realtime reconnected, nobody noticed. Boring tech, done right. #redis",
  },
  {
    key: "keyset",
    author: "elena_docs",
    at: 3.5 * HOUR,
    likes: 10,
    content:
      "New guide: keyset pagination in 10 minutes. A cursor is just the last row you saw, encoded. No more skipped posts on page 2. #webdev #postgres",
  },
  {
    key: "odin",
    author: "noah_learns",
    at: 4 * HOUR,
    likes: 18,
    views: 2410,
    content:
      "Finished The Odin Project's full-stack path today. I started knowing zero JavaScript. Thank you to everyone who answered my questions here. #theodinproject",
  },
  {
    key: "odin-q",
    author: "elena_docs",
    at: 3.8 * HOUR,
    quote: "odin",
    likes: 9,
    content: "This is the kind of post that makes the internet good. Congrats, Noah! #theodinproject",
  },
  {
    key: "dolomites",
    author: "kai_outside",
    at: 5 * HOUR,
    likes: 13,
    image: IMAGES.dolomites,
    content: "Golden hour in the Dolomites. No laptop for three days and I've never had better ideas.",
  },
  {
    key: "feedback",
    author: "jonas_b",
    at: 6 * HOUR,
    likes: 9,
    content:
      "Hot take: your build tool matters far less than your feedback loop. Make the tests fast and everything else follows. #typescript",
  },
  {
    key: "type",
    author: "ada_designs",
    at: 7 * HOUR,
    likes: 8,
    content:
      "Typography tip: tighten letter-spacing on large headings, loosen it on small caps. Your UI will instantly feel more designed. #design",
  },
  {
    key: "dino",
    author: "grace_ok",
    at: 8 * HOUR,
    likes: 16,
    content:
      "Pair programming with my 8-year-old: she named every variable after a dinosaur. The code review was… prehistoric.",
  },

  // The demo account's own posts (source of its LIKE/REPOST/REPLY/QUOTE notifications).
  {
    key: "hello",
    author: "demo",
    at: 3 * HOUR,
    likes: 12,
    views: 960,
    content:
      "Hello Odin Book! Kicking the tires on this portfolio project. What should I check out first? @maya_codes @leo_builds",
  },
  {
    key: "hello-r1",
    author: "maya_codes",
    at: 2.6 * HOUR,
    parent: "hello",
    likes: 6,
    content: "Press ? anywhere for the keyboard shortcuts. Then try the alt-text field in the composer.",
  },
  {
    key: "hello-r2",
    author: "leo_builds",
    at: 2.1 * HOUR,
    parent: "hello",
    likes: 4,
    content: "Messages! The typing indicator is weirdly satisfying.",
  },
  {
    key: "hello-r3",
    author: "priya_sql",
    at: 1.4 * HOUR,
    parent: "hello",
    likes: 3,
    content: "Search for #postgres and thank me later.",
  },

  {
    key: "latte",
    author: "hana_s",
    at: 10 * HOUR,
    likes: 9,
    image: IMAGES.latte,
    content: "Latte art is getting better. Code quality: debatable.",
  },
  {
    key: "clone",
    author: "ravi_js",
    at: 11 * HOUR,
    likes: 10,
    content:
      "TIL structuredClone() is built into every modern browser. Deleting a 2 kB deep-clone helper from our bundle. #javascript #webdev",
  },
  {
    key: "offsite",
    author: "sofia_r",
    at: 12 * HOUR,
    likes: 7,
    image: IMAGES.offsite,
    content: "Remote team offsite, day 2. Whiteboards everywhere, Wi-Fi nowhere.",
  },
  {
    key: "derive",
    author: "lena_react",
    at: 14 * HOUR,
    likes: 12,
    content:
      "React tip: if you're syncing state in a useEffect, you probably want to derive it during render instead. #react",
  },
  {
    key: "breathe",
    author: "ben_oncall",
    at: 16 * HOUR,
    likes: 11,
    content: 'Our on-call runbook now starts with "Breathe." Incidents dropped 0%, panic dropped 80%. #devops',
  },
  {
    key: "shutdown",
    author: "tom_ops",
    at: 18 * HOUR,
    likes: 9,
    content:
      "Graceful shutdown checklist: stop accepting, drain long-lived connections, close the pool, then exit. In that order. Ask me how I know. #devops",
  },
  {
    key: "shutdown-q",
    author: "ben_oncall",
    at: 17 * HOUR,
    quote: "shutdown",
    likes: 6,
    content: 'Adding "drain the realtime connections" to our deploy runbook right now. #devops',
  },
  {
    key: "stars",
    author: "aisha_oss",
    at: 20 * HOUR,
    likes: 17,
    image: IMAGES.editor,
    content:
      "My first open-source library hit 1,000 stars this morning. To everyone who filed an issue: you made it better. #opensource",
  },
  {
    key: "sse",
    author: "demo",
    at: 26 * HOUR,
    likes: 9,
    content:
      "Weekend project: learning how SSE works by reading this app's realtime code. One-way streams cover most of what I thought needed WebSockets. #webdev",
  },
  {
    key: "sse-q",
    author: "elena_docs",
    at: 40 * MIN,
    quote: "sse",
    likes: 7,
    content: "Exactly. Server-sent events for updates plus plain REST for writes is criminally underrated.",
  },
  {
    key: "welcome",
    author: "maya_codes",
    at: 50 * MIN,
    likes: 6,
    content: "@demo welcome aboard! Start with the keyboard shortcuts and the alt-text field in the composer. #a11y",
  },
  {
    key: "triggers",
    author: "priya_sql",
    at: 30 * HOUR,
    likes: 10,
    content:
      "Counters maintained by triggers beat counters maintained by app code. The database never forgets to increment. #postgres",
  },
  {
    key: "landing",
    author: "leo_builds",
    at: 33 * HOUR,
    likes: 8,
    image: IMAGES.imac,
    content: "Landing page v3 is live. Rewrote the headline 14 times and the CSS once. #buildinpublic",
  },
  {
    key: "satisfies",
    author: "jonas_b",
    at: 36 * HOUR,
    likes: 9,
    content: "TypeScript's satisfies operator has quietly replaced half of my type annotations. #typescript",
  },
  {
    key: "idempotent",
    author: "sam_rivera",
    at: 44 * HOUR,
    likes: 8,
    content:
      "Idempotent PUT/DELETE for likes and follows means double-clicks and retries can't corrupt state. Small API choice, big reliability win. #webdev",
  },
  {
    key: "retro",
    author: "zoe_draws",
    at: 2 * DAY,
    likes: 10,
    image: IMAGES.retro,
    content: "Desk tour, retro edition. Yes, the keyboard lights up. No, it doesn't make me faster. #design",
  },
  {
    key: "readme",
    author: "elena_docs",
    at: 2.2 * DAY,
    likes: 9,
    content:
      "Docs rule of thumb: every command in your README should be copy-pasteable and actually work. Every single one. #opensource",
  },
  {
    key: "grid",
    author: "noah_learns",
    at: 2.4 * DAY,
    likes: 7,
    content:
      "Asked a question about CSS grid here yesterday and got six thoughtful answers. This place is lovely. #theodinproject",
  },
  {
    key: "views",
    author: "marcus_t",
    at: 3 * DAY,
    likes: 8,
    content:
      "Moved our view counter from an UPDATE on every request to buffering in Redis and flushing every minute. Write load down 97%. #redis #postgres",
  },
  {
    key: "timezone",
    author: "kai_outside",
    at: 3.3 * DAY,
    likes: 9,
    image: IMAGES.canyon,
    content: "Road-trip debugging: the bug was a timezone. It's always a timezone.",
  },
  {
    key: "gold",
    author: "ada_designs",
    at: 4 * DAY,
    likes: 7,
    content:
      "Gold accent, near-black text on fills, 7:1 contrast. Accessible colour doesn't have to be boring. #design #a11y",
  },
  {
    key: "review",
    author: "ravi_js",
    at: 4.5 * DAY,
    likes: 6,
    content: 'Code review comment of the year: "this works but I don\'t trust it". Fair. #webdev',
  },
  {
    key: "woods",
    author: "grace_ok",
    at: 5 * DAY,
    likes: 8,
    image: IMAGES.forest,
    content: "Took the long way home through the woods. Highly recommended debugging technique.",
  },
  {
    key: "window",
    author: "hana_s",
    at: 5.4 * DAY,
    likes: 6,
    content: "Learning Postgres window functions felt like unlocking a new level. #postgres",
  },
  {
    key: "optimistic",
    author: "lena_react",
    at: 6 * DAY,
    likes: 7,
    content: "Optimistic updates plus a proper rollback: a UI that feels instant and stays honest. #react",
  },
  {
    key: "beach",
    author: "sofia_r",
    at: 6.3 * DAY,
    likes: 6,
    image: IMAGES.coast,
    content: "Async-first means I can answer code reviews from here. Back on Monday.",
  },
];

/** Reposts: [who, postKey, minutes ago]. Followed accounts' reposts show up in the Following feed. */
const SHOWCASE_REPOSTS: [string, string, number][] = [
  ["maya_codes", "stars", 25],
  ["leo_builds", "redis-down", 70],
  ["priya_sql", "keyset", 150],
  ["demo", "odin", 200],
  ["demo", "trgm", 50],
  ["sam_rivera", "hello", 150],
  ["elena_docs", "hello", 100],
  ["noah_learns", "sse", 600],
  ["zoe_draws", "focus", 12],
  ["jonas_b", "feedback", 300],
];

/** Posts the demo account has liked and bookmarked. */
const DEMO_LIKES = ["focus", "mrr", "odin", "trgm", "sketch", "stars", "derive"];
const DEMO_BOOKMARKS = ["trgm", "keyset", "derive", "shutdown", "views", "focus"];

// ---- Generated filler (older than the hand-written posts) ----------------------------------

const TAGS = [
  "buildinpublic",
  "typescript",
  "postgres",
  "react",
  "design",
  "webdev",
  "a11y",
  "opensource",
  "theodinproject",
  "javascript",
  "devops",
  "redis",
  "indiedev",
];

const FILLER_TEMPLATES = [
  (t: string) =>
    `Spent the evening refactoring a #${t} side project. Deleted more code than I wrote, which is the best kind of evening.`,
  (t: string) => `Underrated #${t} skill: reading the changelog before upgrading.`,
  (t: string) => `Today's #${t} lesson: the boring solution was the right one. Again.`,
  (t: string) => `What's one #${t} resource you'd recommend to someone starting today?`,
  (t: string) => `Wrote a short note on what finally made #${t} click for me. Link in bio, coffee in hand.`,
  (t: string) => `The more #${t} I learn, the more I realise how much I don't know. Humbling and fun.`,
  (t: string) => `Small win: our #${t} pipeline is finally green on the first try.`,
  (t: string) => `Unpopular opinion: most #${t} problems are naming problems.`,
  () => "Built a thing. Broke a thing. Fixed a thing. Standard Tuesday.",
  () => "Note to self: write the test first. Note from past self: you won't.",
  () => "Solo dev hours hit different: equal parts magic and misery.",
  () => "Rubber-duck debugging works even better with a real duck. Ask me how I know.",
  () => "Reminder that a walk is a perfectly valid debugging tool.",
  () => "Shipped on a Friday. Living dangerously. (It was a typo fix.)",
];

const FILLER_REPLIES = [
  "This is exactly what I needed today.",
  "Bookmarking this for later.",
  "Counterpoint: have you tried just deleting it?",
  "100% agree. Learned this the hard way.",
  "Saving this for the next time my team asks.",
  "Great thread, thanks for writing it up.",
  "Same experience here. Glad it's not just me.",
  "Following along, keep these coming!",
];

// ---- DMs: [from "me" (demo) or "them", text, minutes ago, read?] ---------------------------

type DmLine = [from: "me" | "them", text: string, minutesAgo: number];
const CONVERSATIONS: { with: string; lines: DmLine[]; unreadFromThem?: number }[] = [
  {
    with: "maya_codes",
    lines: [
      ["them", "Hey! Saw your reply on the focus-ring post. Thanks for testing it 🙏", 240],
      ["me", "Of course! It's the first time I've tabbed through a whole app without getting lost.", 236],
      ["them", "That's the dream. Did anything feel off on mobile?", 230],
      ["me", "The composer was great. Maybe a slightly bigger close button on the sheet?", 30],
      ["them", "Good catch, adding it to the list.", 22],
      ["me", "Want me to file it as an issue so it doesn't get lost?", 4],
    ],
  },
  {
    with: "leo_builds",
    unreadFromThem: 2,
    lines: [
      ["me", "Congrats on 41 customers! How did you find the first ten?", 180],
      ["them", "Honestly? Replying to every single person who complained about the problem.", 42],
      ["them", "Happy to share the cold-DM template if it helps.", 41],
    ],
  },
  {
    with: "priya_sql",
    unreadFromThem: 1,
    lines: [["them", "Quick one: is your demo database seeded with trigram indexes? Search felt instant.", 95]],
  },
  {
    with: "sam_rivera",
    lines: [
      ["me", "Loved the idempotency post. Do you use PUT for every toggle now?", 2 * 24 * 60],
      ["them", "Pretty much. The client sends the state it wants; the server makes it so.", 2 * 24 * 60 - 20],
      ["me", "Stealing that line for my next code review.", 2 * 24 * 60 - 18],
      ["them", "Please do 😄", 2 * 24 * 60 - 15],
    ],
  },
  {
    with: "elena_docs",
    lines: [
      ["them", "Thanks for the feedback on the pagination guide!", 4 * 24 * 60],
      ["me", "It finally made cursors make sense to me.", 4 * 24 * 60 - 30],
    ],
  },
];

// ---- Main ----------------------------------------------------------------------------------

const main = async () => {
  guardEnvironment();
  faker.seed(SEED);
  const started = Date.now();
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

  // ---- Users ----
  const [demoHash, personaHash] = await Promise.all([
    bcrypt.hash(DEMO_PASSWORD, 10),
    bcrypt.hash(PERSONA_PASSWORD, 10),
  ]);
  const everyone = [DEMO, ...PERSONAS];
  const userId = new Map(everyone.map((p) => [p.handle, faker.string.uuid()]));
  const nameOf = new Map(everyone.map((p) => [p.handle, p.name]));
  const id = (handle: string) => {
    const value = userId.get(handle);
    if (!value) throw new Error(`Unknown persona ${handle}`);
    return value;
  };
  await prisma.user.createMany({
    data: everyone.map((p, index) => ({
      id: id(p.handle),
      email: p === DEMO ? DEMO_EMAIL : `${p.handle}@example.com`,
      username: p.name,
      handler: p.handle,
      password: p === DEMO ? demoHash : personaHash,
      about: p.about,
      avatar: p.avatar,
      banner: p.banner,
      isDemo: p === DEMO,
      createdAt: ago((400 - index * 9) * DAY),
    })),
  });
  const handles = everyone.map((p) => p.handle);
  const others = PERSONAS.map((p) => p.handle);

  // ---- Follow graph ----
  const follows: Prisma.FollowsCreateManyInput[] = [];
  const followKey = new Set<string>();
  const follow = (from: string, to: string, at: Date) => {
    const key = `${from}>${to}`;
    if (from === to || followKey.has(key)) return;
    followKey.add(key);
    follows.push({ followerId: id(from), followingId: id(to), createdAt: at });
  };
  DEMO_FOLLOWS.forEach((h, i) => follow("demo", h, ago((40 + i * 3) * DAY)));
  // Followers of the demo account: most of them long ago, three very recently (fresh FOLLOW notifications).
  others
    .slice(0, 15)
    .forEach((h, i) => follow(h, "demo", i < 3 ? ago((0.3 + i * 1.4) * HOUR) : ago((3 + i * 2) * DAY)));
  for (const h of others) {
    for (const target of faker.helpers.arrayElements(others, faker.number.int({ min: 5, max: 11 }))) {
      follow(h, target, ago(faker.number.int({ min: 7, max: 120 }) * DAY));
    }
  }
  await prisma.follows.createMany({ data: follows });

  // ---- Posts ----
  const postRows: Prisma.PostCreateManyInput[] = [];
  const mediaRows: Prisma.MediaCreateManyInput[] = [];
  const postId = new Map<string, string>();
  const posts: {
    id: string;
    authorId: string;
    author: string;
    createdAt: Date;
    parentId: string | null;
    quotedPostId: string | null;
    content: string;
    likes: number;
  }[] = [];

  const addPost = (spec: Omit<PostSpec, "at" | "key"> & { key?: string; createdAt: Date }) => {
    const pid = faker.string.uuid();
    if (spec.key) postId.set(spec.key, pid);
    const parentId = spec.parent ? (postId.get(spec.parent) ?? null) : null;
    const quotedPostId = spec.quote ? (postId.get(spec.quote) ?? null) : null;
    if ((spec.parent && !parentId) || (spec.quote && !quotedPostId)) {
      throw new Error(`Post ${spec.key} references a post defined after it`);
    }
    const likes = spec.likes ?? faker.number.int({ min: 0, max: 7 });
    // Views are not trigger-owned: roughly proportional to engagement.
    const viewCount =
      spec.views ?? likes * faker.number.int({ min: 18, max: 40 }) + faker.number.int({ min: 3, max: 60 });
    postRows.push({
      id: pid,
      content: spec.content,
      authorId: id(spec.author),
      createdAt: spec.createdAt,
      parentId,
      quotedPostId,
      viewCount,
    });
    if (spec.image) {
      mediaRows.push({ id: faker.string.uuid(), postId: pid, type: "IMAGE", createdAt: spec.createdAt, ...spec.image });
    }
    posts.push({
      id: pid,
      authorId: id(spec.author),
      author: spec.author,
      createdAt: spec.createdAt,
      parentId,
      quotedPostId,
      content: spec.content,
      likes,
    });
  };

  // Hand-written posts in chronological order so parents and quoted posts exist first.
  for (const spec of [...SHOWCASE].sort((a, b) => b.at - a.at)) {
    addPost({ ...spec, createdAt: ago(spec.at) });
  }
  // Filler: older than ~8 hours, spread over the last week (trends use a 7-day window).
  const fillerTops: string[] = [];
  for (let i = 0; i < 140; i += 1) {
    const author = faker.helpers.arrayElement(handles.filter((h) => h !== "demo"));
    const template = faker.helpers.arrayElement(FILLER_TEMPLATES);
    const key = `filler-${i}`;
    addPost({
      key,
      author,
      content: template(faker.helpers.arrayElement(TAGS)),
      createdAt: ago(faker.number.int({ min: 8 * 60, max: 7 * 24 * 60 - 30 }) * MIN),
    });
    fillerTops.push(key);
  }
  const postById = new Map(posts.map((p) => [p.id, p]));
  for (let i = 0; i < 90; i += 1) {
    const parentKey = faker.helpers.arrayElement(fillerTops);
    const parent = postById.get(postId.get(parentKey)!)!;
    const author = faker.helpers.arrayElement(others.filter((h) => id(h) !== parent.authorId));
    addPost({
      author,
      content: faker.helpers.arrayElement(FILLER_REPLIES),
      parent: parentKey,
      createdAt: between(parent.createdAt),
    });
  }
  // Older posts first, so createMany inserts parents before replies (FKs are checked per row).
  postRows.sort((a, b) => new Date(a.createdAt!).getTime() - new Date(b.createdAt!).getTime());
  await prisma.post.createMany({ data: postRows });
  await prisma.media.createMany({ data: mediaRows });

  // ---- Likes, reposts, bookmarks ----
  const likeRows: Prisma.LikeCreateManyInput[] = [];
  for (const post of posts) {
    const candidates = handles.filter((h) => id(h) !== post.authorId && h !== "demo");
    for (const h of faker.helpers.arrayElements(candidates, Math.min(post.likes, candidates.length))) {
      likeRows.push({ userId: id(h), postId: post.id, createdAt: engagedAt(post.createdAt) });
    }
  }
  for (const key of DEMO_LIKES) {
    const post = posts.find((p) => p.id === postId.get(key))!;
    likeRows.push({ userId: id("demo"), postId: post.id, createdAt: engagedAt(post.createdAt) });
  }
  await prisma.like.createMany({ data: likeRows, skipDuplicates: true });

  const repostRows: Prisma.RepostCreateManyInput[] = SHOWCASE_REPOSTS.map(([who, key, minutes]) => ({
    userId: id(who),
    postId: postId.get(key)!,
    createdAt: ago(minutes * MIN),
  }));
  for (const post of posts.filter((p) => !p.parentId && p.likes >= 5)) {
    const candidates = others.filter((h) => id(h) !== post.authorId);
    for (const h of faker.helpers.arrayElements(candidates, faker.number.int({ min: 1, max: 4 }))) {
      repostRows.push({ userId: id(h), postId: post.id, createdAt: engagedAt(post.createdAt) });
    }
  }
  await prisma.repost.createMany({ data: repostRows, skipDuplicates: true });

  const bookmarkRows: Prisma.BookmarkCreateManyInput[] = DEMO_BOOKMARKS.map((key, i) => ({
    userId: id("demo"),
    postId: postId.get(key)!,
    createdAt: ago((i + 1) * 37 * MIN),
  }));
  for (const post of posts.filter((p) => p.likes >= 8)) {
    for (const h of faker.helpers.arrayElements(others, faker.number.int({ min: 1, max: 3 }))) {
      bookmarkRows.push({ userId: id(h), postId: post.id, createdAt: engagedAt(post.createdAt) });
    }
  }
  await prisma.bookmark.createMany({ data: bookmarkRows, skipDuplicates: true });

  // ---- Notifications, derived from the rows above (for every user) ----
  const authorOf = new Map(posts.map((p) => [p.id, p.authorId]));
  const handleById = new Map(handles.map((h) => [id(h), h]));
  const notificationRows: Prisma.NotificationCreateManyInput[] = [];
  const verbs: Record<NotificationType, string> = {
    LIKE: "liked your post",
    REPOST: "reposted your post",
    REPLY: "replied to your post",
    QUOTE: "quoted your post",
    MENTION: "mentioned you in a post",
    FOLLOW: "followed you",
  };
  const notify = (
    type: NotificationType,
    recipientId: string,
    actorId: string,
    at: Date,
    notificationPostId?: string,
  ) => {
    if (recipientId === actorId) return;
    notificationRows.push({
      type,
      userId: recipientId,
      relatedUserId: actorId,
      postId: notificationPostId ?? null,
      content: `${nameOf.get(handleById.get(actorId)!)} ${verbs[type]}`,
      createdAt: at,
      // Anything older than three hours has been seen.
      isRead: at.getTime() < NOW - 3 * HOUR,
    });
  };
  for (const like of likeRows)
    notify("LIKE", authorOf.get(like.postId)!, like.userId, like.createdAt as Date, like.postId);
  for (const repost of repostRows)
    notify("REPOST", authorOf.get(repost.postId)!, repost.userId, repost.createdAt as Date, repost.postId);
  for (const f of follows) notify("FOLLOW", f.followingId, f.followerId, f.createdAt as Date);
  for (const post of posts) {
    if (post.parentId) notify("REPLY", authorOf.get(post.parentId)!, post.authorId, post.createdAt, post.id);
    if (post.quotedPostId) notify("QUOTE", authorOf.get(post.quotedPostId)!, post.authorId, post.createdAt, post.id);
    for (const match of post.content.matchAll(/@([A-Za-z0-9_]{2,15})/g)) {
      const mentioned = userId.get(match[1].toLowerCase());
      // A reply already notifies the parent's author.
      if (mentioned && !(post.parentId && authorOf.get(post.parentId) === mentioned)) {
        notify("MENTION", mentioned, post.authorId, post.createdAt, post.id);
      }
    }
  }
  await prisma.notification.createMany({ data: notificationRows, skipDuplicates: true });

  // ---- Direct messages ----
  const messageRows: Prisma.MessageCreateManyInput[] = [];
  for (const conversation of CONVERSATIONS) {
    const partner = id(conversation.with);
    const unreadFrom = conversation.lines.length - (conversation.unreadFromThem ?? 0);
    conversation.lines.forEach(([from, content, minutes], index) => {
      const fromMe = from === "me";
      messageRows.push({
        id: faker.string.uuid(),
        content,
        senderId: fromMe ? id("demo") : partner,
        recipientId: fromMe ? partner : id("demo"),
        createdAt: ago(minutes * MIN),
        // The partner has read everything the demo account sent ("Seen").
        isRead: fromMe || index < unreadFrom,
      });
    });
  }
  // A little background chatter between personas.
  for (let i = 0; i < 12; i += 1) {
    const [a, b] = faker.helpers.arrayElements(others, 2);
    messageRows.push({
      id: faker.string.uuid(),
      content: faker.helpers.arrayElement(FILLER_REPLIES),
      senderId: id(a),
      recipientId: id(b),
      createdAt: ago(faker.number.int({ min: 60, max: 5 * 24 * 60 }) * MIN),
      isRead: true,
    });
  }
  await prisma.message.createMany({ data: messageRows });

  const demoNotifications = notificationRows.filter((n) => n.userId === id("demo")).length;
  console.log(
    [
      `✓ ${everyone.length} users, ${follows.length} follows`,
      `✓ ${posts.length} posts (${posts.filter((p) => p.parentId).length} replies, ${posts.filter((p) => p.quotedPostId).length} quotes, ${mediaRows.length} with images)`,
      `✓ ${likeRows.length} likes, ${repostRows.length} reposts, ${bookmarkRows.length} bookmarks`,
      `✓ ${notificationRows.length} notifications (${demoNotifications} for the demo account), ${messageRows.length} messages`,
    ].join("\n"),
  );
  console.log(`\nSeed complete in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
  console.log(`\nLog in with:\n  demo (read-only): ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  console.log(`  full access:      maya_codes@example.com / ${PERSONA_PASSWORD} (any persona: <handle>@example.com)\n`);
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
