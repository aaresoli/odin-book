import type { Request, Response } from "express";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import logger from "../../lib/logger.js";
import {
  registerPresence,
  releasePresence,
  subscribeToRealtimeEvents,
  type RealtimeMessage,
} from "../../lib/realtime.js";
import { broadcastPresence } from "./presence.js";
import { consumeTicket } from "./tickets.js";

export const MAX_STREAMS_PER_USER = 5;
export const HEARTBEAT_MS = 15_000;
/** Every Nth heartbeat re-checks the user's token version (backstop if a revocation event is missed). */
export const REVALIDATE_EVERY_HEARTBEATS = 4;
const RETRY_MS = 5_000;

type Stream = {
  userId: string;
  tokenVersion: number;
  res: Response;
  close: () => Promise<void>;
};

const streams = new Set<Stream>();
const streamsPerUser = new Map<string, number>();

export const getOpenStreamCount = (userId?: string): number =>
  userId ? (streamsPerUser.get(userId) ?? 0) : streams.size;

const writeSafe = (res: Response, chunk: string): boolean => {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(chunk);
    return true;
  } catch {
    return false;
  }
};

const formatEvent = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * `GET /api/realtime/stream?ticket=…` (SEC-18, BE-06, BE-07, K8).
 * Cleanup is registered before any await and is idempotent; every write is guarded.
 */
export const openStream = async (req: Request, res: Response): Promise<void> => {
  const ticket = typeof req.query.ticket === "string" ? req.query.ticket : "";
  if (!ticket) throw AppError.unauthorized("Missing realtime ticket");

  const identity = await consumeTicket(ticket);
  if (!identity) throw AppError.unauthorized("Invalid or expired realtime ticket");
  const { userId, tokenVersion } = identity;

  // A ticket issued before "log out everywhere" / a password change is no longer valid (R1-01).
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { tokenVersion: true } });
  if (!user || user.tokenVersion !== tokenVersion) {
    throw AppError.unauthorized("Invalid or expired realtime ticket");
  }

  // Reserve a slot synchronously (no await between check and increment).
  const current = streamsPerUser.get(userId) ?? 0;
  if (current >= MAX_STREAMS_PER_USER) {
    throw AppError.rateLimited("Too many open realtime connections", 30);
  }
  streamsPerUser.set(userId, current + 1);

  let closed = false;
  let registration: Promise<boolean> | null = null;
  let unsubscribe: (() => void) | null = null;
  let heartbeat: NodeJS.Timeout | null = null;
  let resolveClosed: () => void = () => undefined;
  const closedPromise = new Promise<void>((resolve) => {
    resolveClosed = resolve;
  });

  const stream: Stream = {
    userId,
    tokenVersion,
    res,
    close: async () => {
      if (!closed) cleanup();
      await closedPromise;
    },
  };

  function cleanup() {
    if (closed) return;
    closed = true;
    streams.delete(stream);
    const remaining = (streamsPerUser.get(userId) ?? 1) - 1;
    if (remaining > 0) streamsPerUser.set(userId, remaining);
    else streamsPerUser.delete(userId);
    if (heartbeat) clearInterval(heartbeat);
    unsubscribe?.();
    if (!res.writableEnded) {
      try {
        res.end();
      } catch {
        // socket already gone
      }
    }
    // Release only after registration finished, so the two never interleave in Redis.
    const finish = registration
      ? registration
          .catch(() => false)
          .then(() => releasePresence(userId))
          .then((wentOffline) => (wentOffline ? broadcastPresence(userId, false) : undefined))
      : Promise.resolve();
    finish
      .catch((error: unknown) => logger.debug({ err: error }, "Stream cleanup failed"))
      .finally(() => resolveClosed());
  }

  req.on("close", cleanup);
  res.on("error", cleanup);
  streams.add(stream);

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  req.socket.setKeepAlive(true);
  req.socket.setNoDelay(true);

  writeSafe(res, `retry: ${RETRY_MS}\n\n`);
  writeSafe(res, formatEvent("connected", { userId }));

  unsubscribe = subscribeToRealtimeEvents(userId, ({ event, payload }: RealtimeMessage) => {
    if (event === "session:revoked") {
      const revokedBelow = (payload as { tokenVersion?: unknown } | null)?.tokenVersion;
      if (typeof revokedBelow === "number" && tokenVersion < revokedBelow) cleanup();
      return;
    }
    if (!writeSafe(res, formatEvent(event, payload))) cleanup();
  });

  let beats = 0;
  heartbeat = setInterval(() => {
    if (!writeSafe(res, ": ping\n\n")) {
      cleanup();
      return;
    }
    beats += 1;
    if (beats % REVALIDATE_EVERY_HEARTBEATS !== 0) return;
    prisma.user
      .findUnique({ where: { id: userId }, select: { tokenVersion: true } })
      .then((current) => {
        if (!current || current.tokenVersion !== tokenVersion) cleanup();
      })
      .catch((error: unknown) => logger.debug({ err: error }, "Stream revalidation failed"));
  }, HEARTBEAT_MS);
  heartbeat.unref();

  if (closed) {
    cleanup();
    return;
  }

  registration = registerPresence(userId);
  const cameOnline = await registration;
  // If the client left meanwhile, cleanup() releases presence (after registration) and
  // broadcasts "offline" when appropriate; don't announce "online".
  if (!closed && cameOnline) await broadcastPresence(userId, true);
};

/** Graceful shutdown: send `shutdown`, end every stream, wait for presence cleanup. */
export const closeAllRealtimeStreams = async (): Promise<void> => {
  const open = [...streams];
  for (const stream of open) {
    writeSafe(stream.res, `retry: 1000\n\n${formatEvent("shutdown", {})}`);
  }
  await Promise.allSettled(open.map((stream) => stream.close()));
};
