import express, { type Request, type Response } from "express";
import { notificationsQuerySchema } from "../../../../shared/schemas/users.js";
import asyncHandler from "../../lib/asyncHandler.js";
import { getValidated, validate } from "../../middleware/validate.js";
import { countUnread, listNotifications, markAllRead } from "./notifications.service.js";

/** Mounted at `/api/user/notifications` by the users router (auth applied upstream). */
const router = express.Router();

const getNotifications = async (req: Request, res: Response): Promise<void> => {
  const { cursor, limit, filter } = getValidated(res, "query", notificationsQuerySchema);
  res.json(await listNotifications(req.user.id, cursor, limit, filter));
};

const getUnreadCount = async (req: Request, res: Response): Promise<void> => {
  res.json({ count: await countUnread(req.user.id) });
};

const readAll = async (req: Request, res: Response): Promise<void> => {
  await markAllRead(req.user.id);
  res.json({ success: true });
};

router.get("/", validate(notificationsQuerySchema, "query"), asyncHandler(getNotifications));
router.get("/unread-count", asyncHandler(getUnreadCount));
router.post("/read-all", asyncHandler(readAll));
router.post("/", asyncHandler(readAll)); // legacy alias (one release)

export default router;
