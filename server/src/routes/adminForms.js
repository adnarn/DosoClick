import { Router } from "express";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate, requireRole } from "../middleware/auth.js";
import {
  closeAdminProgrammeForm,
  createAdminProgrammeForm,
  deleteAdminProgrammeForm,
  duplicateAdminProgrammeForm,
  getAdminProgrammeForm,
  listAdminProgrammeForms,
  openAdminProgrammeForm,
  updateAdminProgrammeForm,
} from "../services/adminForms.js";

export const createAdminFormsRouter = (deps) => {
  const { db, config } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate);
  router.use(requireRole("admin"));

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const forms = await listAdminProgrammeForms(db);
      res.status(200).json({ success: true, forms });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const form = await getAdminProgrammeForm(db, req.params.id);
      res.status(200).json({ success: true, form });
    }),
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const form = await createAdminProgrammeForm({
        db,
        actor: req.user,
        payload: req.body || {},
      });
      res.status(201).json({ success: true, form });
    }),
  );

  router.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      const form = await updateAdminProgrammeForm({
        db,
        actor: req.user,
        id: req.params.id,
        payload: req.body || {},
      });
      res.status(200).json({ success: true, form });
    }),
  );

  router.post(
    "/:id/duplicate",
    asyncHandler(async (req, res) => {
      const form = await duplicateAdminProgrammeForm({
        db,
        actor: req.user,
        id: req.params.id,
      });
      res.status(201).json({ success: true, form });
    }),
  );

  router.post(
    "/:id/open",
    asyncHandler(async (req, res) => {
      const form = await openAdminProgrammeForm({
        db,
        actor: req.user,
        id: req.params.id,
      });
      res.status(200).json({ success: true, form });
    }),
  );

  router.post(
    "/:id/close",
    asyncHandler(async (req, res) => {
      const form = await closeAdminProgrammeForm({
        db,
        actor: req.user,
        id: req.params.id,
      });
      res.status(200).json({ success: true, form });
    }),
  );

  router.delete(
    "/:id",
    asyncHandler(async (req, res) => {
      const result = await deleteAdminProgrammeForm({
        db,
        actor: req.user,
        id: req.params.id,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  return router;
};
