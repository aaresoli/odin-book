/**
 * Trending hashtags (BE-21, SEC-21, FE-16): global, last 7 days, live posts only, read through
 * the trigger-maintained `PostHashtag` table. Ranked by distinct authors (one spammy account
 * can't take over), then by posts. Cached globally for 60 s when Redis is available.
 */
import type { TrendingTopic } from "../../../../../shared/types.js";
import prisma from "../../../db/prisma.js";
import logger from "../../../lib/logger.js";
import { getReadyCommandClient } from "../../../lib/redis.js";
import { limitSql } from "../../../lib/sql.js";

export const TRENDS_CACHE_KEY = "trends:global:v2";
const TRENDS_CACHE_SECONDS = 60;
const TRENDS_WINDOW_DAYS = 7;
const TRENDS_LIMIT = 10;

export async function computeTrends(): Promise<TrendingTopic[]> {
  const since = new Date(Date.now() - TRENDS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = await prisma.$queryRaw<Array<{ tag: string; count: number }>>`
    SELECT h."tag" AS tag, COUNT(*)::int AS count
    FROM "PostHashtag" h
    JOIN "Post" p ON p.id = h."postId"
    WHERE h."createdAt" >= ${since}
      AND p."deletedAt" IS NULL
    GROUP BY h."tag"
    ORDER BY COUNT(DISTINCT p."authorId") DESC, COUNT(*) DESC, h."tag" ASC
    LIMIT ${limitSql(TRENDS_LIMIT)}`;
  return rows.map((row) => ({ tag: row.tag, count: row.count }));
}

export async function getTrends(): Promise<TrendingTopic[]> {
  const client = getReadyCommandClient();
  if (client) {
    try {
      const cached = await client.get(TRENDS_CACHE_KEY);
      if (cached) return JSON.parse(cached) as TrendingTopic[];
    } catch (error) {
      logger.debug({ err: error }, "Trends cache read failed");
    }
  }

  const topics = await computeTrends();

  if (client) {
    try {
      await client.set(TRENDS_CACHE_KEY, JSON.stringify(topics), { EX: TRENDS_CACHE_SECONDS });
    } catch (error) {
      logger.debug({ err: error }, "Trends cache write failed");
    }
  }
  return topics;
}
