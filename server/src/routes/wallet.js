import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import { getWallet, listTransactions } from "../services/ledger.js";
import { isDuplicateKeyError, AppError, unauthorized } from "../utils/errors.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import { validateBody } from "../middleware/validate.js";
import { syncReservedAccountTransactions } from "../services/monnifyPayments.js";

const reservedAccountSchema = z
  .object({
    bvn: z.string().regex(/^\d{11}$/).optional(),
    nin: z.string().regex(/^\d{11}$/).optional(),
    consent: z.literal(true),
    retryNoProviderAccount: z.literal(true).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.bvn || value.nin), {
    path: ["bvn"],
    message: "Provide either a BVN or NIN.",
  });

const accountCreationLimiter = () =>
  rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({
        success: false,
        error: {
          code: "ACCOUNT_RATE_LIMITED",
          message: "Too many account creation requests. Please try again later.",
        },
      }),
  });

const serializeReservedAccount = (account) => ({
  accountReference: account.accountReference,
  status: account.status,
  accounts: (account.accounts || []).map(({ accountNumber, bankName }) => ({
    accountNumber,
    bankName,
  })),
  createdAt: account.createdAt,
  updatedAt: account.updatedAt,
});

const sendExistingAccount = (res, account, fundingFeeNaira) =>
  res
    .status(["PROCESSING", "RETRYING"].includes(account.status) ? 202 : 200)
    .json({
      success: true,
      account: serializeReservedAccount(account),
      fundingFeeNaira,
    });

export const createWalletRouter = (deps) => {
  const { db, client, config, monnifyClient } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate);

  const walletSyncLimiter = rateLimit({
    windowMs: 60_000,
    max: 1,
    keyGenerator: (req) => `wallet-sync:${req.user.id}`,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({
        success: false,
        error: {
          code: "WALLET_SYNC_RATE_LIMITED",
          message: "Please wait before refreshing your wallet again.",
        },
      }),
  });

  router.get(
    "/account",
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.user.id);
      if (!userId) throw unauthorized("AUTH_REQUIRED", "Authentication required.");
      const account = await db
        .collection("wallet_accounts")
        .findOne({ userId }, { projection: { _id: 0 } });
      if (!account) {
        return res.status(200).json({
          success: true,
          account: null,
          fundingFeeNaira: config.fundingFeeNaira,
        });
      }
      return res.status(200).json({
        success: true,
        account: serializeReservedAccount(account),
        fundingFeeNaira: config.fundingFeeNaira,
      });
    }),
  );

  router.post(
    "/account",
    accountCreationLimiter(),
    validateBody(reservedAccountSchema),
    asyncHandler(async (req, res) => {
      if (!req.user.emailVerified) {
        throw new AppError(
          403,
          "EMAIL_VERIFICATION_REQUIRED",
          "Verify your email before creating a reserved account.",
        );
      }
      if (!monnifyClient?.configured) {
        throw new AppError(
          503,
          "MONNIFY_NOT_CONFIGURED",
          "Reserved account creation is not configured.",
        );
      }

      const userId = toObjectId(req.user.id);
      if (!userId) throw unauthorized("AUTH_REQUIRED", "Authentication required.");
      const accountReference = `DOSACLICK-${toObjectIdString(userId)}`;
      const accounts = db.collection("wallet_accounts");
      const existing = await accounts.findOne({
        userId,
        accountReference,
      });
      let reservationStatus = "PROCESSING";
      if (existing) {
        const canRetryFailed = existing.status === "FAILED";
        const canRetryStaleProcessing =
          existing.status === "PROCESSING" &&
          existing.updatedAt instanceof Date &&
          existing.updatedAt.getTime() <= Date.now() - 5 * 60 * 1000;
        if (
          req.body.retryNoProviderAccount !== true ||
          (!canRetryFailed && !canRetryStaleProcessing)
        ) {
          return sendExistingAccount(res, existing, config.fundingFeeNaira);
        }

        const retryClaim = await accounts.updateOne(
          {
            userId,
            accountReference,
            status: existing.status,
            ...(canRetryStaleProcessing
              ? { updatedAt: { $lte: new Date(Date.now() - 5 * 60 * 1000) } }
              : {}),
          },
          { $set: { status: "RETRYING", updatedAt: new Date() } },
        );
        if (retryClaim.matchedCount !== 1) {
          const current = await accounts.findOne({ userId, accountReference });
          return sendExistingAccount(
            res,
            current || existing,
            config.fundingFeeNaira,
          );
        }
        reservationStatus = "RETRYING";
      } else {
        const now = new Date();
        const reservation = {
          userId,
          accountReference,
          accounts: [],
          status: reservationStatus,
          createdAt: now,
          updatedAt: now,
        };
        try {
          await accounts.insertOne(reservation);
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
          const duplicate = await accounts.findOne({
            userId,
            accountReference,
          });
          if (!duplicate) throw error;
          return sendExistingAccount(res, duplicate, config.fundingFeeNaira);
        }
      }

      let providerAccount;
      try {
        providerAccount = await monnifyClient.createReservedAccount({
          accountReference,
          accountName: req.user.name,
          customerEmail: req.user.email,
          customerName: req.user.name,
          bvn: req.body.bvn,
          nin: req.body.nin,
        });
      } catch (error) {
        await accounts.updateOne(
          {
            userId,
            accountReference,
            status: { $in: ["PROCESSING", "RETRYING"] },
          },
          {
            $set: {
              status: error?.providerRejected ? "FAILED" : "PROCESSING",
              updatedAt: new Date(),
            },
          },
        );
        if (error instanceof AppError) throw error;
        throw new AppError(
          502,
          "MONNIFY_ACCOUNT_FAILED",
          "Reserved account creation could not be confirmed. Check the account status before retrying.",
        );
      }

      const providerAccounts = Array.isArray(providerAccount?.accounts)
        ? providerAccount.accounts
        : [];
      if (
        providerAccount?.accountReference !== accountReference ||
        typeof providerAccount.status !== "string" ||
        providerAccounts.length === 0 ||
        providerAccounts.some(
          (entry) =>
            typeof entry?.accountNumber !== "string" ||
            typeof entry?.bankName !== "string",
        )
      ) {
        await accounts.updateOne(
          { userId, accountReference, status: "RETRYING" },
          { $set: { status: "PROCESSING", updatedAt: new Date() } },
        );
        throw new AppError(
          502,
          "MONNIFY_INVALID_ACCOUNT_RESPONSE",
          "Reserved account creation returned an invalid response. Check the account status before retrying.",
        );
      }

      await accounts.updateOne(
        {
          userId,
          accountReference,
          status: { $in: ["PROCESSING", "RETRYING"] },
        },
        {
          $set: {
            accounts: providerAccounts.map(({ accountNumber, bankName }) => ({
              accountNumber,
              bankName,
            })),
            status: providerAccount.status,
            updatedAt: new Date(),
          },
        },
      );
      const created = await accounts.findOne(
        { userId, accountReference },
        { projection: { _id: 0 } },
      );
      return res.status(201).json({
        success: true,
        account: serializeReservedAccount(created),
        fundingFeeNaira: config.fundingFeeNaira,
      });
    }),
  );

  router.post(
    "/sync",
    walletSyncLimiter,
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.user.id);
      if (!userId) throw unauthorized("AUTH_REQUIRED", "Authentication required.");
      const account = await db.collection("wallet_accounts").findOne({ userId });
      if (!account) {
        throw new AppError(
          404,
          "WALLET_ACCOUNT_NOT_FOUND",
          "Create a reserved account before syncing payments.",
        );
      }
      if (
        account.status === "PROCESSING" ||
        !Array.isArray(account.accounts) ||
        account.accounts.length === 0
      ) {
        throw new AppError(
          409,
          "WALLET_ACCOUNT_PROCESSING",
          "Reserved account setup is still processing. Payment sync is unavailable until account details are ready.",
        );
      }
      if (!monnifyClient?.configured) {
        throw new AppError(
          503,
          "MONNIFY_NOT_CONFIGURED",
          "Payment sync is not configured.",
        );
      }

      const result = await syncReservedAccountTransactions({
        db,
        client,
        config,
        monnifyClient,
        account,
        actorId: req.user.id,
        actorRole: req.user.role,
        source: "wallet_refresh",
      });
      const wallet = await getWallet(db, userId);
      res.status(200).json({ success: true, ...result, wallet });
    }),
  );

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
