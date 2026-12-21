import { Router } from "express";

import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  processMonnifyWebhook,
  verifyMonnifyWebhookSignature,
} from "../services/webhookService.js";
import { unauthorized } from "../utils/errors.js";

export const createWebhooksRouter = (deps) => {
  const { db, client, config, monnifyClient } = deps;
  const router = Router();

  router.post(
    "/monnify",
    (req, res, next) => {
      const signature = req.get("monnify-signature");
      if (
        !verifyMonnifyWebhookSignature(
          req.rawBody || Buffer.alloc(0),
          signature,
          config.monnify?.secretKey,
        )
      ) {
        return next(
          unauthorized(
            "INVALID_SIGNATURE",
            "Webhook signature verification failed.",
          ),
        );
      }
      return next();
    },
    asyncHandler(async (req, res) => {
      const result = await processMonnifyWebhook({
        db,
        client,
        config,
        monnifyClient,
        payload: req.body,
      });

      if (result.duplicate) {
        return res.status(200).json({
          success: true,
          received: true,
          duplicate: true,
        });
      }
      if (result.reviewRequired) {
        return res.status(200).json({
          success: true,
          received: true,
          reviewRequired: true,
          reason: result.reason,
        });
      }
      if (result.ignored) {
        return res.status(200).json({
          success: true,
          received: true,
          ignored: true,
        });
      }

      return res.status(200).json({
        success: true,
        received: true,
        duplicate: false,
        transactionId: result.transactionId,
        balance: result.balance,
        creditedAmount: result.creditedAmount,
        fee: result.fee,
      });
    }),
  );

  return router;
};
