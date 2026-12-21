import { Router } from "express";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import { createServiceRequestReceiptPdf } from "../utils/serviceRequestReceipt.js";
import { badRequest, forbidden, notFound } from "../utils/errors.js";
import { toObjectId } from "../utils/ids.js";

export const createRequestsRouter = ({ db, config }) => {
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate);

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
