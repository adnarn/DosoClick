import { Router } from "express";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import {
  buildCompletedResponse,
  buildRefundResponse,
  executeServiceRequest,
  listServiceHistory,
} from "../services/serviceRequests.js";
import { badRequest, forbidden, notFound, unprocessable } from "../utils/errors.js";
import { toObjectId } from "../utils/ids.js";

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

const isNimc = (service, catalogue) =>
  typeof catalogue?.isNimcService === "function"
    ? catalogue.isNimcService(service)
    : service.category === "nimc" || Boolean(service.nimc);

const findService = (catalogue, serviceId) => {
  if (typeof catalogue?.getServiceById === "function") {
    return catalogue.getServiceById(serviceId);
  }
  return (catalogue?.services || []).find((entry) => entry.id === serviceId) || null;
};

export const createServicesRouter = (deps) => {
  const { db, client, config, logger, providerAdapter, catalogue } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const list = (catalogue?.services || []).map((entry) => {
        const nimc = isNimc(entry, catalogue);
        const enabled =
          Boolean(entry.enabled) && (!nimc || config.enableNimcServices);
        return {
          id: entry.id,
          name: entry.name,
          category: entry.category,
          description: entry.description,
          price: entry.price,
          currency: entry.currency || "NGN",
          enabled,
          nimc,
          available: enabled && (entry.requiredRoles || []).includes(req.user.role),
          requiredRoles: entry.requiredRoles || [],
          requestable: Boolean(entry.requestable),
        };
      });
      res.status(200).json({ success: true, services: list });
    }),
  );

  router.get(
    "/history",
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.user.id);
      if (!userId) throw badRequest("INVALID_USER", "Invalid authenticated user.");
      const entries = await listServiceHistory(db, userId, {
        limit: req.query.limit,
      });
      res.status(200).json({ success: true, entries });
    }),
  );

  router.post(
    "/:serviceId",
    asyncHandler(async (req, res) => {
      const service = findService(catalogue, req.params.serviceId);
      if (!service) {
        throw notFound("SERVICE_NOT_FOUND", "Service not found.");
      }

      if (!service.requestable) {
        throw badRequest(
          "SERVICE_NOT_REQUESTABLE",
          "This service does not accept direct requests.",
        );
      }

      const nimc = isNimc(service, catalogue);
      if (nimc && !config.enableNimcServices) {
        logger.warn("Blocked NIMC service request: licence disabled", {
          userId: req.user.id,
          serviceId: service.id,
        });
        throw forbidden(
          "NIMC_LICENCE_REQUIRED",
          "Requires NIMC licence. NIMC Services are disabled.",
        );
      }

      if (!service.enabled) {
        throw forbidden(
          "SERVICE_DISABLED",
          "This service is currently disabled.",
        );
      }

      if (!(service.requiredRoles || []).includes(req.user.role)) {
        logger.warn("Service request denied for role", {
          userId: req.user.id,
          role: req.user.role,
          serviceId: service.id,
        });
        throw forbidden(
          "FORBIDDEN",
          "You do not have permission to use this service.",
        );
      }

      const idempotencyKey = (req.get("Idempotency-Key") || "").trim();
      if (!idempotencyKey) {
        throw badRequest(
          "IDEMPOTENCY_KEY_REQUIRED",
          "Idempotency-Key header is required for service requests.",
        );
      }
      if (!IDEMPOTENCY_PATTERN.test(idempotencyKey)) {
        throw badRequest(
          "INVALID_IDEMPOTENCY_KEY",
          "Idempotency-Key must be 1-128 characters using letters, numbers, ., _, : or -.",
        );
      }

      const inputs = req.body?.inputs;
      if (!inputs || typeof inputs !== "object" || Array.isArray(inputs)) {
        throw unprocessable(
          "VALIDATION_ERROR",
          "Please check the submitted details.",
          { fields: { inputs: "Inputs must be an object." } },
        );
      }

      const result = await executeServiceRequest({
        db,
        client,
        config,
        logger,
        providerAdapter,
        user: req.user,
        service,
        inputs,
        idempotencyKey,
      });

      if (result.outcome === "completed") {
        return res
          .status(200)
          .json(buildCompletedResponse(result.request, result.replay));
      }
      return res
        .status(502)
        .json(buildRefundResponse(result.request, result.replay));
    }),
  );

  return router;
};
