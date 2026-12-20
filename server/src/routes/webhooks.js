import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { validateBody } from "../middleware/validate.js";
import {
  processWalletFundingWebhook,
  verifyWebhookSignature,
} from "../services/webhookService.js";
import { unauthorized } from "../utils/errors.js";

const webhookSchema = z
  .object({
    eventId: z.string().trim().min(1).max(200),
    type: z.literal("wallet.funding.succeeded"),
    data: z
      .object({
        userId: z
          .string()
          .regex(/^[a-f\d]{24}$/i, "Invalid userId."),
        amount: z.number().int().positive().max(100000000),
        currency: z.enum(["NGN"]).optional(),
        reference: z.string().trim().min(1).max(120),
      })
      .strict(),
  })
  .strict();

export const createWebhooksRouter = (deps) => {
  const { db, client, config, logger } = deps;
  const router = Router();

  router.post(
    "/wallet-funding",
    (req, res, next) => {
      const rawBody = req.rawBody || Buffer.alloc(0);
      const signature = req.get("x-webhook-signature");
      if (
        !verifyWebhookSignature(rawBody, signature, config.webhookSecret)
      ) {
        logger.warn("Rejected webhook with invalid signature", {
          ip: req.ip,
        });
        return next(
          unauthorized(
            "INVALID_SIGNATURE",
            "Webhook signature verification failed.",
          ),
        );
      }
      return next();
    },
    validateBody(webhookSchema),
    asyncHandler(async (req, res) => {
      const result = await processWalletFundingWebhook({
        db,
        client,
        config,
        payload: req.body,
        rawBody: req.rawBody || Buffer.alloc(0),
        signatureHeader: req.get("x-webhook-signature"),
        logger,
      });

      if (result.duplicate) {
        return res.status(200).json({
          success: true,
          received: true,
          duplicate: true,
          eventId: req.body.eventId,
          status: result.event?.status || "processed",
        });
      }

      return res.status(200).json({
        success: true,
        received: true,
        duplicate: false,
        eventId: req.body.eventId,
        transactionId: result.transactionId,
        balance: result.balance,
      });
    }),
  );

  return router;
};
