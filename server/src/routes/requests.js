import { Router } from "express";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import { createSensitiveAccessLimiter } from "../middleware/rateLimit.js";
import { createServiceRequestReceiptPdf } from "../utils/serviceRequestReceipt.js";
import { createPinCardPdf, getPinCardProduct } from "../utils/pinCard.js";
import { badRequest, conflict, forbidden, gone, notFound } from "../utils/errors.js";
import { toObjectId } from "../utils/ids.js";
import { logAudit } from "../services/audit.js";
import { createServiceRequestReference } from "../services/serviceRequests.js";
import { revealStockPinResult } from "../services/pinStock.js";
import { decryptValue } from "../utils/encryption.js";

export const createRequestsRouter = ({ db, config }) => {
  const authenticate = createAuthenticate({ db, config });
  const pinCardLimiter = createSensitiveAccessLimiter(config, {
    scope: "pin-card",
  });
  const router = Router();

  router.use(authenticate);

  router.get(
    "/:id/pin",
    asyncHandler(async (req, res) => {
      const requestObjectId = toObjectId(req.params.id);
      const requestFilter = requestObjectId
        ? { _id: requestObjectId }
        : { reference: req.params.id };

      const request = await db.collection("service_requests").findOne(
        requestFilter,
        {
          projection: {
            _id: 1,
            userId: 1,
            serviceId: 1,
            status: 1,
            resultType: 1,
            result: 1,
          },
        },
      );
      if (!request) {
        throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
      }
      const requestId = request._id;

      const isOwner = request.userId?.toString() === req.user.id;
      const isAdmin = req.user.role === "admin";
      await logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: isOwner || isAdmin
          ? "service.pin_revealed"
          : "service.pin_reveal_denied",
        resourceType: "service_request",
        resourceId: requestId,
        serviceId: request.serviceId,
        metadata: { authorized: isOwner || isAdmin },
      });

      if (!isOwner && !isAdmin) {
        throw forbidden(
          "FORBIDDEN",
          "Only the request owner or an admin can reveal this PIN.",
        );
      }
      if (request.resultType !== "pin" || request.status !== "completed") {
        throw notFound("PIN_RESULT_NOT_FOUND", "PIN result not found.");
      }

      const isRevealable = (field) =>
        Boolean(
          field &&
            field.encrypted &&
            !field.redacted &&
            field.iv &&
            field.data &&
            field.authTag,
        );
      const pin = request.result?.pin;
      const serial = request.result?.serial;
      // WAEC requires a serial, NECO serial is optional. If a stored serial
      // exists it must still be revealable alongside the PIN.
      if (!isRevealable(pin) || (serial && !isRevealable(serial))) {
        throw notFound("PIN_RESULT_EXPIRED", "PIN result is no longer available.");
      }

      res.status(200).json({
        success: true,
        pin: decryptValue(pin, config.fieldEncryptionKey),
        ...(serial
          ? { serial: decryptValue(serial, config.fieldEncryptionKey) }
          : {}),
      });
    }),
  );

  router.get(
    "/:id/pin-card",
    pinCardLimiter,
    asyncHandler(async (req, res) => {
      const requestObjectId = toObjectId(req.params.id);
      const requestFilter = requestObjectId
        ? { _id: requestObjectId }
        : { reference: req.params.id };

      const request = await db.collection("service_requests").findOne(
        requestFilter,
        {
          projection: {
            _id: 1,
            userId: 1,
            serviceId: 1,
            status: 1,
            resultType: 1,
            result: 1,
            reference: 1,
            createdAt: 1,
            completedAt: 1,
            updatedAt: 1,
            refundedAt: 1,
          },
        },
      );
      if (!request) {
        throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
      }

      const isOwner = request.userId?.toString() === req.user.id;
      const isAdmin = req.user.role === "admin";
      const authorized = isOwner || isAdmin;
      const product = getPinCardProduct(request.serviceId);

      let failure = null;
      let revealed = null;
      if (!authorized) {
        failure = forbidden(
          "FORBIDDEN",
          "Only the request owner or an admin can access this PIN card.",
        );
      } else if (request.status === "refunded" || request.refundedAt) {
        failure = conflict(
          "PIN_CARD_REFUNDED",
          "This request was refunded, so a PIN card is no longer available.",
        );
      } else if (request.status !== "completed") {
        failure = conflict(
          "PIN_CARD_NOT_COMPLETED",
          "A PIN card is only available after the request is completed.",
        );
      } else if (!product || request.resultType !== "pin") {
        failure = notFound(
          "PIN_CARD_NOT_AVAILABLE",
          "A PIN card is not available for this request.",
        );
      } else if (
        request.result?.pin?.redacted ||
        request.result?.serial?.redacted
      ) {
        failure = gone(
          "PIN_CARD_REDACTED",
          "PIN details were redacted by the retention policy and can no longer be included on a card.",
        );
      } else {
        revealed = revealStockPinResult(request, config);
        if (!revealed) {
          failure = gone(
            "PIN_CARD_EXPIRED",
            "PIN details are no longer available for this card.",
          );
        }
      }

      await logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: failure
          ? "service.pin_card_denied"
          : "service.pin_card_generated",
        resourceType: "service_request",
        resourceId: request._id,
        serviceId: request.serviceId,
        metadata: {
          authorized,
          outcome: failure ? failure.code : "generated",
        },
      });

      if (failure) throw failure;

      const pdf = await createPinCardPdf({
        brandName: config.brandName || "DosaClick",
        product,
        pin: revealed.pin,
        serial: revealed.serial || null,
        reference:
          request.reference || createServiceRequestReference(request._id),
        date:
          request.completedAt ||
          request.createdAt ||
          request.updatedAt ||
          new Date(),
      });

      const download = String(req.query.download || "").toLowerCase();
      const disposition = ["1", "true", "yes"].includes(download)
        ? "attachment"
        : "inline";
      const filename = `pin-card-${request._id.toHexString()}.pdf`;
      res
        .status(200)
        .set({
          "Cache-Control": "no-store",
          Pragma: "no-cache",
          "Content-Disposition": `${disposition}; filename="${filename}"`,
        })
        .type("application/pdf")
        .send(pdf);
    }),
  );

  router.get(
    "/:id/receipt",
    asyncHandler(async (req, res) => {
      const requestId = toObjectId(req.params.id);
      if (!requestId) {
        throw badRequest("INVALID_REQUEST_ID", "Invalid request ID.");
      }

      const request = await db.collection("service_requests").findOne(
        { _id: requestId },
        {
          projection: {
            _id: 1,
            userId: 1,
            reference: 1,
            providerReference: 1,
            serviceName: 1,
            status: 1,
            amount: 1,
            currency: 1,
            maskedInputs: 1,
            createdAt: 1,
            updatedAt: 1,
            failureReason: 1,
            rejectionReason: 1,
            "error.message": 1,
          },
        },
      );
      if (!request) {
        throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
      }

      const isOwner = request.userId?.toString() === req.user.id;
      if (!isOwner && req.user.role !== "admin") {
        throw forbidden(
          "FORBIDDEN",
          "You do not have permission to access this receipt.",
        );
      }

      const pdf = createServiceRequestReceiptPdf(request);
      res
        .status(200)
        .set({
          "Cache-Control": "private, no-store",
          "Content-Disposition": `attachment; filename="receipt-${requestId.toHexString()}.pdf"`,
        })
        .type("application/pdf")
        .send(pdf);
    }),
  );

  return router;
};
