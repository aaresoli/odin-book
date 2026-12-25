-- Scale dataset for benchmarks. Run AFTER `npm run db:seed` on the bench database: it keeps the
-- seeded personas (so logins work) and adds ~5k users, ~200k posts, ~1M likes and friends.
-- Seed the pseudo-random generator for similar distributions. Use the same populated database
-- for comparisons because UUIDs and timestamps change on reset. Keep counter/hashtag triggers on.
SELECT setseed(0.42);

-- Users -------------------------------------------------------------------------------------
INSERT INTO "User" (id, email, username, handler, password, about, avatar, "createdAt")
SELECT gen_random_uuid()::text,
       'bench' || g || '@example.com',
       'Bench User ' || g,
       'bench_' || g,
       (SELECT password FROM "User" WHERE handler = 'maya_codes'),
       'Benchmark persona #' || g || ' — writes about code, coffee and #webdev',
       'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=400&h=400&fit=crop&auto=format&q=80',
       now() - (random() * interval '700 days')
FROM generate_series(1::bigint, 5000) g;

CREATE TEMP TABLE u AS SELECT id, row_number() OVER (ORDER BY id) AS n FROM "User";
CREATE INDEX ON u (n);
ANALYZE u;

-- Follows: every bench user follows ~60 users; the seeded personas follow ~400.
INSERT INTO "Follows" ("followerId", "followingId", "createdAt")
SELECT a.id, b.id, now() - (random() * interval '300 days')
FROM u a
JOIN "User" au ON au.id = a.id
JOIN LATERAL generate_series(1, CASE WHEN au.handler NOT LIKE 'bench\_%' THEN 400 ELSE 60 END) s ON true
JOIN u b ON b.n = 1 + ((a.n * 7919 + s * 104729) % (SELECT count(*) FROM u))
WHERE a.id <> b.id
ON CONFLICT DO NOTHING;

-- Posts: 200k top-level + replies, spread over 120 days, with hashtags and mentions.
CREATE TEMP TABLE tags(t text, i int);
INSERT INTO tags VALUES ('webdev',0),('typescript',1),('react',2),('coffee',3),('design',4),('postgres',5),
  ('travel',6),('music',7),('buildinpublic',8),('opensource',9),('photography',10),('ai',11);

INSERT INTO "Post" (id, content, "authorId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text,
       'Benchmark post ' || g || ': ' ||
         (ARRAY['Shipping a new feature today.','Hot take: tabs > spaces.','Anyone else debugging at 2am?',
                'Just finished a long run, feeling great.','Reading about database indexes again.',
                'The best code is the code you delete.','Coffee number three. Send help.',
                'Weekend project: a tiny compiler.'])[1 + (g % 8)] ||
         ' #' || (SELECT t FROM tags WHERE i = g % 12) ||
         CASE WHEN g % 5 = 0 THEN ' #' || (SELECT t FROM tags WHERE i = (g / 5) % 12) ELSE '' END,
       (SELECT id FROM u WHERE n = 1 + (g * 2654435761 % (SELECT count(*) FROM u))),
       ts, ts
FROM (SELECT g, now() - (random() * interval '120 days') AS ts FROM generate_series(1::bigint, 200000) g) s;

CREATE TEMP TABLE p AS SELECT id, "createdAt", row_number() OVER (ORDER BY id) AS n FROM "Post" WHERE "parentId" IS NULL;
CREATE INDEX ON p (n);
ANALYZE p;

-- 60k replies to random posts.
INSERT INTO "Post" (id, content, "authorId", "parentId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Reply ' || g || ': totally agree with this.',
       (SELECT id FROM u WHERE n = 1 + (g * 40503 % (SELECT count(*) FROM u))),
       pp.id, pp."createdAt" + interval '5 minutes', pp."createdAt" + interval '5 minutes'
FROM generate_series(1::bigint, 60000) g
JOIN p pp ON pp.n = 1 + (g * 7177 % (SELECT count(*) FROM p));

-- 10k quote posts.
INSERT INTO "Post" (id, content, "authorId", "quotedPostId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Quoting this one ' || g || ' #webdev',
       (SELECT id FROM u WHERE n = 1 + (g * 31337 % (SELECT count(*) FROM u))),
       pp.id, pp."createdAt" + interval '1 hour', pp."createdAt" + interval '1 hour'
FROM generate_series(1::bigint, 10000) g
JOIN p pp ON pp.n = 1 + (g * 9973 % (SELECT count(*) FROM p));

-- Media on ~10% of top-level posts.
INSERT INTO "Media" (id, url, type, "postId", "createdAt", alt, width, height)
SELECT gen_random_uuid()::text,
       'https://images.unsplash.com/photo-1558655146-9f40138edfeb?w=1200&h=800&fit=crop&auto=format&q=80',
       'IMAGE', pp.id, pp."createdAt", 'Benchmark image', 1200, 800
FROM p pp WHERE pp.n % 10 = 0;

-- Likes ~1M (statement-level trigger maintains likeCount in one UPDATE).
INSERT INTO "Like" ("userId", "postId", "createdAt")
SELECT uu.id, pp.id, pp."createdAt" + (random() * interval '2 days')
FROM generate_series(1::bigint, 1000000) g
JOIN u uu ON uu.n = 1 + (g * 2246822519 % (SELECT count(*) FROM u))
JOIN p pp ON pp.n = 1 + ((g * 3266489917 + g / 7) % (SELECT count(*) FROM p))
ON CONFLICT DO NOTHING;

-- Reposts ~60k, bookmarks ~60k.
INSERT INTO "Repost" (id, "userId", "postId", "createdAt")
SELECT gen_random_uuid()::text, uu.id, pp.id, pp."createdAt" + (random() * interval '1 day')
FROM generate_series(1::bigint, 60000) g
JOIN u uu ON uu.n = 1 + (g * 668265263 % (SELECT count(*) FROM u))
JOIN p pp ON pp.n = 1 + ((g * 374761393) % (SELECT count(*) FROM p))
ON CONFLICT DO NOTHING;

INSERT INTO "Bookmark" ("userId", "postId", "createdAt")
SELECT uu.id, pp.id, pp."createdAt" + (random() * interval '1 day')
FROM generate_series(1::bigint, 60000) g
JOIN u uu ON uu.n = 1 + (g * 1103515245 % (SELECT count(*) FROM u))
JOIN p pp ON pp.n = 1 + ((g * 12345 + 17) % (SELECT count(*) FROM p))
ON CONFLICT DO NOTHING;

-- Notifications ~300k (likes on each user's posts).
INSERT INTO "Notification" (id, "userId", type, content, "isRead", "createdAt", "relatedUserId", "postId")
SELECT gen_random_uuid()::text, po."authorId", 'LIKE', 'liked your post', random() < 0.8, l."createdAt", l."userId", l."postId"
FROM "Like" l JOIN "Post" po ON po.id = l."postId"
WHERE l."userId" <> po."authorId" AND random() < 0.3
ON CONFLICT DO NOTHING;

-- Messages ~50k between random pairs, plus a busy inbox for the personas.
INSERT INTO "Message" (id, content, "senderId", "recipientId", "createdAt", "isRead")
SELECT gen_random_uuid()::text, 'Hey! message ' || g, a.id, b.id, now() - (random() * interval '60 days'), random() < 0.7
FROM generate_series(1::bigint, 50000) g
JOIN u a ON a.n = 1 + (g * 2654435761 % (SELECT count(*) FROM u))
JOIN u b ON b.n = 1 + ((g * 40503 + (g % 30)) % 30)
WHERE a.id <> b.id;

ANALYZE;
