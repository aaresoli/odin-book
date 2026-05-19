import express from "express";
import jwt from "jsonwebtoken";
import { AppError } from "../../lib/AppError.js";
import logger from "../../lib/logger.js";
import {
  markUserOffline,
  markUserOnline,
  publishRealtimeEvent,
  subscribeToRealtimeEvents,
} from "../../lib/realtime.js";

const router = express.Router();
const HEARTBEAT_MS = 15000;
const PRESENCE_REFRESH_MS = 30000;

router.get("/stream", async (req, res) => {
  const token = req.query.token;
  if (!token || typeof token !== "string") {
    res.status(401).json({ message: "Missing realtime token" });
    return;
  }

  let userId: string;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET as string);
    if (!decoded || typeof decoded !== "object" || !("id" in decoded)) {
      throw AppError.unauthorized("Invalid realtime token");
    }
    userId = (decoded as jwt.JwtPayload).id as string;
  } catch (error) {
    logger.warn({ err: error }, "Realtime auth error");
    res.status(403).json({ message: "Invalid or expired realtime token" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ userId, ok: true })}\n\n`);

  await markUserOnline(userId);
  await publishRealtimeEvent(userId, "presence", { userId, online: true });

  const unsubscribe = await subscribeToRealtimeEvents(userId, ({ event, payload }) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write("event: heartbeat\ndata: {}\n\n");
  }, HEARTBEAT_MS);

  const presenceRefresh = setInterval(() => {
    void markUserOnline(userId);
  }, PRESENCE_REFRESH_MS);

  req.on("close", async () => {
    clearInterval(heartbeat);
    clearInterval(presenceRefresh);
    await unsubscribe();
    await markUserOffline(userId);
    await publishRealtimeEvent(userId, "presence", { userId, online: false });
    res.end();
  });
});

export default router;
