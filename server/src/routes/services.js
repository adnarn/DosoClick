import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import {
  buildCompletedResponse,
  buildPendingResponse,
  buildRefundResponse,
  executeServiceRequest,
  getServiceRequestReference,
  listServiceHistory,
} from "../services/serviceRequests.js";
import { displayServiceInputs } from "../utils/encryption.js";
import { badRequest, forbidden, notFound, unprocessable } from "../utils/errors.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import { isServiceEnabled } from "../config/catalogue.js";
import {
  getBulkServiceConfig,
  serializeBulkServiceConfig,
} from "../services/bulkJobs.js";
import { revealStockPinResult } from "../services/pinStock.js";

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const serviceRequestsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z
      .enum([
        "pending",
        "processing",
        "completed",
        "rejected",
        "refunded",
        "failed",
      ])
      .optional(),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const requestMessage = (doc) =>
  doc.resultType === "pin" && doc.status === "completed"
    ? "PIN ready"
    : [
        doc.failureReason,
        doc.rejectionReason,
        doc.error?.message,
        doc.note,
        doc.result?.message,
      ].find((message) => typeof message === "string" && message.trim()) || null;

const serializeUserServiceRequest = (doc) => ({
  reference: getServiceRequestReference(doc),
  serviceName: doc.serviceName,
  status: doc.status,
  maskedInputs: displayServiceInputs(doc.maskedInputs || {}),
  message: requestMessage(doc),
  refundReference: doc.refundReference || null,
  price: doc.amount,
  quantity:
    doc.quantity || (Array.isArray(doc.result?.pins) ? doc.result.pins.length : 1),
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
  hasResult: Boolean(doc.result || doc.fileReference),
});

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
  const { db, client, config, logger, providerAdapter, catalogue, emailAdapter } =
    deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const enabledList = config.enabledNimcServices || [];
      const serviceEntries = catalogue?.services || [];
      let settingsByService = new Map();
      if (serviceEntries.some((entry) => entry.bulk)) {
        try {
          const settings = await db
            .collection("service_settings")
            .find({})
            .toArray();
          settingsByService = new Map(
            settings.map((setting) => [setting._id || setting.serviceId, setting]),
          );
        } catch {
          settingsByService = new Map();
        }
      }

      const list = serviceEntries.map((entry) => {
        const nimc = isNimc(entry, catalogue);
        const enabled =
          typeof catalogue?.isServiceEnabled === "function"
            ? catalogue.isServiceEnabled(entry, enabledList)
            : isServiceEnabled(entry, enabledList);
        const bulkConfig = getBulkServiceConfig(entry);
        let bulk = null;
        if (bulkConfig) {
          const stored = settingsByService.get(entry.id);
          const storedFee = Number(stored?.slipFee);
          bulk = {
            ...serializeBulkServiceConfig(bulkConfig),
            slipFee:
              stored && Number.isFinite(storedFee) && storedFee >= 0
                ? Math.floor(storedFee)
                : bulkConfig.slipFee,
          };
        }
        return {
          id: entry.id,
          name: entry.name,
          category: entry.category,
          subgroup: entry.subgroup || null,
          description: entry.description,
          price: entry.price,
          currency: entry.currency || "NGN",
          enabled,
          nimc,
          available: enabled && (entry.requiredRoles || []).includes(req.user.role),
          requiredRoles: entry.requiredRoles || [],
          requestable: Boolean(entry.requestable),
          fulfilment: entry.fulfilment || "manual",
          badge: entry.badge || null,
          disabledReason: !enabled && nimc ? "Requires NIMC licence" : null,
          ...(bulk ? { bulk } : {}),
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

  router.get(
    "/:serviceId/requests",
    asyncHandler(async (req, res) => {
      const parsed = serviceRequestsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }

      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }

      const { page, limit, status, search } = parsed.data;
      const filter = {
        userId,
        serviceId: req.params.serviceId,
      };
      if (status === "failed") {
        filter.status = { $in: ["rejected", "refunded"] };
      } else if (status) {
        filter.status = status;
      }
      if (search) {
        const referencePattern = new RegExp(escapeRegex(search), "i");
        filter.$or = [
          { reference: referencePattern },
          { providerReference: referencePattern },
          { refundReference: referencePattern },
        ];
      }

      const [total, docs] = await Promise.all([
        db.collection("service_requests").countDocuments(filter),
        db
          .collection("service_requests")
          .find(filter)
          .project({
            _id: 1,
            reference: 1,
            providerReference: 1,
            serviceName: 1,
            status: 1,
            maskedInputs: 1,
            failureReason: 1,
            rejectionReason: 1,
            "error.message": 1,
            note: 1,
            resultType: 1,
            result: 1,
            fileReference: 1,
            refundReference: 1,
            amount: 1,
            quantity: 1,
            createdAt: 1,
            updatedAt: 1,
          })
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),
      ]);

      res.status(200).json({
        success: true,
        requests: docs.map(serializeUserServiceRequest),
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
      const enabledList = config.enabledNimcServices || [];
      const nimcListed =
        !nimc ||
        (enabledList instanceof Set
          ? enabledList.has(service.id)
          : Array.isArray(enabledList) && enabledList.includes(service.id));
      if (nimc && !nimcListed) {
        logger.warn("Blocked NIMC service request: service not enabled", {
          userId: req.user.id,
          serviceId: service.id,
        });
        throw forbidden(
          "NIMC_LICENCE_REQUIRED",
          "Requires NIMC licence. This NIMC service is not enabled on this server.",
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
        emailAdapter,
        user: req.user,
        service,
        inputs,
        idempotencyKey,
        quantity: req.body?.quantity,
      });

      if (result.outcome === "pending") {
        return res
          .status(200)
          .json(buildPendingResponse(result.request, result.replay));
      }
      if (result.outcome === "completed") {
        const pinResult =
          result.request?.resultType === "pin" &&
          result.request?.fulfilment === "stock"
            ? revealStockPinResult(result.request, config)
            : null;
        return res
          .status(200)
          .json(
            buildCompletedResponse(result.request, result.replay, pinResult),
          );
      }
      return res
        .status(502)
        .json(buildRefundResponse(result.request, result.replay));
    }),
  );

  return router;
};
