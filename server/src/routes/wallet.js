import { Router } from "express";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import { getWallet, listTransactions } from "../services/ledger.js";
import { toObjectId } from "../utils/ids.js";
import { unauthorized } from "../utils/errors.js";

export const createWalletRouter = (deps) => {
  const { db, config } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.user.id);
      if (!userId) throw unauthorized("AUTH_REQUIRED", "Authentication required.");
      const wallet = await getWallet(db, userId);
      res.status(200).json({
        success: true,
        wallet,
        balance: wallet.balance,
        currency: wallet.currency,
        updatedAt: wallet.updatedAt,
      });
    }),
  );

  router.get(
    "/transactions",
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.user.id);
      if (!userId) throw unauthorized("AUTH_REQUIRED", "Authentication required.");
      const transactions = await listTransactions(db, userId, {
        limit: req.query.limit,
      });
      res.status(200).json({ success: true, transactions });
    }),
  );

  return router;
};
