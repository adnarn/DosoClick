import { Router } from "express";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate, requireRole } from "../middleware/auth.js";
import { serializeAuditLog } from "../services/audit.js";

export const createAuditRouter = (deps) => {
  const { db, config } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate, requireRole("admin"));

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
      const filter = {};
      if (req.query.action) filter.action = String(req.query.action);
      const logs = await db
        .collection("audit_logs")
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit)
        .toArray();
      res.status(200).json({
        success: true,
        logs: logs.map(serializeAuditLog),
      });
    }),
  );

  return router;
};
