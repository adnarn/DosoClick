import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";

import { MAX_FORM_UPLOAD_BYTES } from "../config/programmeForms.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import {
  buildFormSubmissionPendingResponse,
  ensureDefaultFormsSeeded,
  listProgrammeFormSubmissions,
  serializeForm,
  submitProgrammeForm,
} from "../services/forms.js";
import { logAudit } from "../services/audit.js";
import {
  resolveFormUploadPath,
  serializeFormUploads,
} from "../services/formUploads.js";
import {
  badRequest,
  forbidden,
  notFound,
} from "../utils/errors.js";
import { toObjectId } from "../utils/ids.js";

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

const formUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FORM_UPLOAD_BYTES,
    files: 20,
    fields: 50,
    fieldSize: 1024 * 1024,
  },
});

const receiveFormUpload = (req, res, next) => {
  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (!contentType.startsWith("multipart/form-data")) {
    return next();
  }
  return formUpload.any()(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return next(
          badRequest("FILE_TOO_LARGE", "Files must be 5 MB or smaller."),
        );
      }
      if (error.code === "LIMIT_FILE_COUNT") {
        return next(
          badRequest("TOO_MANY_FILES", "Too many files were uploaded."),
        );
      }
      return next(
        badRequest("INVALID_FORM_DATA", "The submitted form data is invalid."),
      );
    }
    return next(error);
  });
};

const parseInputs = (req) => {
  const raw = req.body?.inputs;
  if (raw === undefined) return {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  return null;
};

const sanitizeDownloadName = (upload) => {
  const extension = path.extname(upload.storedName || "");
  const fallback = `${upload.fieldKey || "upload"}${extension}`;
  const raw = path.basename(upload.originalName || fallback);
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .trim();
  return cleaned || fallback;
};

export const createFormsRouter = (deps) => {
  const { db, client, config, logger } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      await ensureDefaultFormsSeeded(db);
      const forms = await db
        .collection("forms")
        .find({})
        .sort({ createdAt: 1, _id: 1 })
        .toArray();
      res.status(200).json({
        success: true,
        forms: forms.map(serializeForm),
      });
    }),
  );

  router.get(
    "/uploads/:uploadId",
    asyncHandler(async (req, res) => {
      const uploadId = toObjectId(req.params.uploadId);
      if (!uploadId) {
        throw badRequest("INVALID_UPLOAD_ID", "Invalid upload ID.");
      }

      const request = await db.collection("service_requests").findOne({
        "formUploads.id": uploadId,
      });

      if (!request) {
        await logAudit(db, {
          actorId: req.user.id,
          actorRole: req.user.role,
          action: "form.upload_access_denied",
          resourceType: "form_upload",
          resourceId: uploadId,
          metadata: {
            uploadId: uploadId.toHexString(),
            reason: "not_found",
          },
        });
        throw notFound("UPLOAD_NOT_FOUND", "Upload not found.");
      }

      const upload = (request.formUploads || []).find(
        (entry) => entry.id?.toString() === uploadId.toHexString(),
      );
      const auditBase = {
        actorId: req.user.id,
        actorRole: req.user.role,
        resourceType: "form_upload",
        resourceId: upload?.id || uploadId,
        serviceId: request.serviceId,
        metadata: {
          uploadId: uploadId.toHexString(),
          requestId: request._id.toString(),
          formSlug: request.formSlug || null,
          formVersion: request.formVersion || null,
          fieldKey: upload?.fieldKey || null,
        },
      };

      const isOwner = request.userId?.toString() === req.user.id;
      const isAdmin = req.user.role === "admin";
      const isAssignedStaff =
        req.user.role === "staff" &&
        request.claimedBy?.toString() === req.user.id;

      if (!upload || (!isOwner && !isAdmin && !isAssignedStaff)) {
        await logAudit(db, {
          ...auditBase,
          action: "form.upload_access_denied",
          metadata: {
            ...auditBase.metadata,
            reason: upload ? "not_authorized" : "missing_upload",
          },
        });
        throw forbidden(
          "FORBIDDEN",
          "You do not have permission to access this upload.",
        );
      }

      if (upload.deletedAt) {
        await logAudit(db, {
          ...auditBase,
          action: "form.upload_access_denied",
          metadata: { ...auditBase.metadata, reason: "deleted" },
        });
        throw notFound(
          "UPLOAD_DELETED",
          "This upload has been deleted under the retention policy.",
        );
      }

      const filePath = resolveFormUploadPath(upload.storedName);
      if (!filePath || !fs.existsSync(filePath)) {
        await logAudit(db, {
          ...auditBase,
          action: "form.upload_access_denied",
          metadata: { ...auditBase.metadata, reason: "file_missing" },
        });
        throw notFound("UPLOAD_NOT_FOUND", "Upload file not found.");
      }

      await logAudit(db, {
        ...auditBase,
        action: "form.upload_downloaded",
      });

      res.setHeader("Cache-Control", "private, no-store");
      res.download(filePath, sanitizeDownloadName(upload));
    }),
  );

  router.get(
    "/:slug",
    asyncHandler(async (req, res) => {
      await ensureDefaultFormsSeeded(db);
      const form = await db
        .collection("forms")
        .findOne({ slug: req.params.slug });
      if (!form) {
        throw notFound("FORM_NOT_FOUND", "Form not found.");
      }
      res.status(200).json({ success: true, form: serializeForm(form) });
    }),
  );

  router.get(
    "/:slug/submissions",
    asyncHandler(async (req, res) => {
      await ensureDefaultFormsSeeded(db);
      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }
      const form = await db
        .collection("forms")
        .findOne({ slug: req.params.slug });
      if (!form) {
        throw notFound("FORM_NOT_FOUND", "Form not found.");
      }
      const submissions = await listProgrammeFormSubmissions(
        db,
        userId,
        req.params.slug,
        { limit: req.query.limit },
      );
      res.status(200).json({ success: true, submissions });
    }),
  );

  router.post(
    "/:slug/submissions",
    receiveFormUpload,
    asyncHandler(async (req, res) => {
      const idempotencyKey = (req.get("Idempotency-Key") || "").trim();
      if (!idempotencyKey) {
        throw badRequest(
          "IDEMPOTENCY_KEY_REQUIRED",
          "Idempotency-Key header is required for form submissions.",
        );
      }
      if (!IDEMPOTENCY_PATTERN.test(idempotencyKey)) {
        throw badRequest(
          "INVALID_IDEMPOTENCY_KEY",
          "Idempotency-Key must be 1-128 characters using letters, numbers, ., _, : or -.",
        );
      }

      const form = await db
        .collection("forms")
        .findOne({ slug: req.params.slug });
      if (!form) {
        await ensureDefaultFormsSeeded(db);
      }
      const existingForm =
        form ||
        (await db
          .collection("forms")
          .findOne({ slug: req.params.slug }));
      if (!existingForm) {
        throw notFound("FORM_NOT_FOUND", "Form not found.");
      }

      const inputs = parseInputs(req);
      if (!inputs) {
        throw badRequest(
          "INVALID_FORM_DATA",
          "The submitted form data must be a JSON object.",
        );
      }

      const result = await submitProgrammeForm({
        db,
        client,
        config,
        logger,
        user: req.user,
        form: existingForm,
        values: inputs,
        files: Array.isArray(req.files) ? req.files : [],
        idempotencyKey,
      });

      res
        .status(200)
        .json(buildFormSubmissionPendingResponse(result, existingForm));
    }),
  );

  router.get(
    "/:slug/uploads",
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }
      const docs = await db
        .collection("service_requests")
        .find(
          { userId, formSlug: req.params.slug },
          { projection: { _id: 1, formUploads: 1 } },
        )
        .toArray();
      res.status(200).json({
        success: true,
        uploads: docs.flatMap((doc) =>
          serializeFormUploads(
            (doc.formUploads || []).map((upload) => ({
              ...upload,
              requestId: doc._id,
            })),
          ),
        ),
      });
    }),
  );

  return router;
};
