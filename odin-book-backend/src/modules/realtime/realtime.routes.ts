import express, { type RequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../../lib/AppError.js";
import asyncHandler from "../../lib/asyncHandler.js";
import { getOnlineUsers } from "../../lib/realtime.js";
import verifyToken from "../../middleware/auth.js";
import { filterBlocked, filterDmPartners } from "./presence.js";
import { openStream } from "./streams.js";
import { TICKET_TTL_SECONDS, issueTicket } from "./tickets.js";

const MAX_PRESENCE_IDS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const presenceQuerySchema = z.object({
  ids: z
    .string()
    .max(MAX_PRESENCE_IDS * 37)
    .transform((value) => [
      ...new Set(
        value
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    ])
    .refine((ids) => ids.length <= MAX_PRESENCE_IDS, { message: `At most ${MAX_PRESENCE_IDS} ids` })
    .refine((ids) => ids.every((id) => UUID.test(id)), { message: "ids must be UUIDs" })
    .meta({ description: `Up to ${MAX_PRESENCE_IDS} user ids, comma-separated.` }),
});

export const createRealtimeRouter = (ticketLimiter?: RequestHandler) => {
  const router = express.Router();

  router.post(
    "/ticket",
    verifyToken,
    ...(ticketLimiter ? [ticketLimiter] : []),
    asyncHandler(async (req, res) => {
      const ticket = await issueTicket({ userId: req.user.id, tokenVersion: req.user.tokenVersion });
      res.json({ ticket, expiresIn: TICKET_TTL_SECONDS });
    }),
  );

  router.get("/stream", asyncHandler(openStream));

  router.get(
    "/presence",
    verifyToken,
    asyncHandler(async (req, res) => {
      const parsed = presenceQuerySchema.safeParse({ ids: typeof req.query.ids === "string" ? req.query.ids : "" });
      if (!parsed.success) {
        throw AppError.validation(parsed.error.issues[0]?.message || "Invalid ids", z.flattenError(parsed.error));
      }
      const partners = await filterDmPartners(req.user.id, parsed.data.ids);
      const visible = await filterBlocked(req.user.id, partners);
      res.json({ online: await getOnlineUsers(visible) });
    }),
  );

  return router;
};

export default createRealtimeRouter;
