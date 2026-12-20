import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import { badRequest, notFound } from "../utils/errors.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";

const listNotificationsSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
  })
  .strict();

const serializeNotification = (notification) => ({
  id: toObjectIdString(notification._id),
  type: notification.type,
  title: notification.title,
  body: notification.body,
  requestId: toObjectIdString(notification.requestId),
  serviceId: notification.serviceId,
  readAt: notification.readAt || null,
  createdAt: notification.createdAt,
});

export const createNotificationsRouter = (deps) => {
  const { db, config } = deps;
  const router = Router();

  router.use(createAuthenticate({ db, config }));

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const parsed = listNotificationsSchema.safeParse({
        page: req.query.page,
        limit: req.query.limit,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }

      const { page, limit } = parsed.data;
      const userId = toObjectId(req.user.id);
      const filter = { userId };
      const unreadFilter = { userId, readAt: null };
      const [total, unreadCount, notifications] = await Promise.all([
        db.collection("notifications").countDocuments(filter),
        db.collection("notifications").countDocuments(unreadFilter),
        db
          .collection("notifications")
          .find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),
      ]);

      res.status(200).json({
        success: true,
        notifications: notifications.map(serializeNotification),
        unreadCount,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    }),
  );

  router.post(
    "/read-all",
    asyncHandler(async (req, res) => {
      const result = await db.collection("notifications").updateMany(
        { userId: toObjectId(req.user.id), readAt: null },
        { $set: { readAt: new Date() } },
      );
      res.status(200).json({
        success: true,
        modifiedCount: result.modifiedCount,
      });
    }),
  );

  router.post(
    "/:id/read",
    asyncHandler(async (req, res) => {
      const notificationId = toObjectId(req.params.id);
      if (!notificationId) {
        throw badRequest("INVALID_NOTIFICATION_ID", "Invalid notification ID.");
      }

      const ownerFilter = {
        _id: notificationId,
        userId: toObjectId(req.user.id),
      };
      const notification = await db
        .collection("notifications")
        .findOneAndUpdate(
          { ...ownerFilter, readAt: null },
          { $set: { readAt: new Date() } },
          { returnDocument: "after" },
        );
      const existing =
        notification || (await db.collection("notifications").findOne(ownerFilter));
      if (!existing) {
        throw notFound("NOTIFICATION_NOT_FOUND", "Notification not found.");
      }

      res.status(200).json({
        success: true,
        notification: serializeNotification(existing),
      });
    }),
  );

  return router;
};
