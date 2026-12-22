/**
 * Obviously fake data used only when VITE_USE_MOCK=true for pure-frontend demos.
 * Mirrors the real backend API contract. Nothing in this file is real customer,
 * account, or financial data.
 */

import { getServiceById, isNimcService, isServiceAvailable, services } from "@/config/services";
import { validateServiceInputs, hasValidationErrors } from "@/config/serviceValidation";
import { executeProviderOperation } from "@/services/providers";
import { ApiError } from "@/api/errors";
import { maskFields } from "@/utils/mask";

export const DEMO_TOKEN = "demo-access-token-not-a-real-credential";

export const DEMO_USER = Object.freeze({
  id: "demo-user-001",
  name: "Demo Admin",
  email: "demo@dosaclick.local",
  role: "admin",
  emailVerified: true,
  createdAt: "2026-01-01T09:00:00.000Z",
});

export const DEMO_WALLET = Object.freeze({
  balance: 48250,
  currency: "NGN",
  updatedAt: "2026-01-05T09:00:00.000Z",
});

const INITIAL_DEMO_TRANSACTIONS = [
  {
    id: "demo-tx-101",
    type: "debit",
    reason: "service_purchase",
    title: "Data bundle — Demo 2GB",
    amount: 1500,
    currency: "NGN",
    balanceBefore: 49750,
    balanceAfter: 48250,
    status: "completed",
    reference: "MOCK-DEBIT-101",
    createdAt: "2026-01-05T08:30:00.000Z",
  },
  {
    id: "demo-tx-102",
    type: "debit",
    reason: "service_purchase",
    title: "Phone verification — Sample",
    amount: 500,
    currency: "NGN",
    balanceBefore: 50250,
    balanceAfter: 49750,
    status: "completed",
    reference: "MOCK-DEBIT-102",
    createdAt: "2026-01-04T16:10:00.000Z",
  },
  {
    id: "demo-tx-103",
    type: "credit",
    reason: "wallet_funding",
    title: "Wallet funding — Fake deposit",
    amount: 50250,
    currency: "NGN",
    balanceBefore: 0,
    balanceAfter: 50250,
    status: "completed",
    reference: "MOCK-FUND-103",
    createdAt: "2026-01-03T11:00:00.000Z",
  },
];

const INITIAL_DEMO_NOTIFICATIONS = [
  {
    id: "demo-notification-1",
    type: "completed",
    title: "Request completed",
    body: "NIN Verification - nin: 12*******01",
    requestId: "demo-request-100",
    serviceId: "nin-verification",
    readAt: null,
    createdAt: "2026-01-05T09:00:00.000Z",
  },
];

let mockWalletBalance = DEMO_WALLET.balance;
let mockTransactions = [...INITIAL_DEMO_TRANSACTIONS];
let mockWalletAccount = null;
let mockHistory = [];
let mockNotifications = INITIAL_DEMO_NOTIFICATIONS.map((item) => ({ ...item }));
const mockIdempotency = new Map();

export const resetMockState = () => {
  mockWalletBalance = DEMO_WALLET.balance;
  mockTransactions = [...INITIAL_DEMO_TRANSACTIONS];
  mockWalletAccount = null;
  mockHistory = [];
  mockNotifications = INITIAL_DEMO_NOTIFICATIONS.map((item) => ({ ...item }));
  mockIdempotency.clear();
};

const parseRequestBody = (body) => {
  if (!body) return {};
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof body === "object") return body;
  return {};
};

const withQuery = (endpoint) => String(endpoint).split("?")[0];

export async function mockRequest(endpoint, options = {}) {
  const path = withQuery(endpoint);
  const method = (options.method || "GET").toUpperCase();

  if (path === "/auth/login" && method === "POST") {
    return {
      success: true,
      user: { ...DEMO_USER },
      tokenType: "Bearer",
      accessToken: DEMO_TOKEN,
      expiresIn: "15m",
    };
  }

  if (path === "/auth/register" && method === "POST") {
    return {
      success: true,
      user: { ...DEMO_USER },
      tokenType: "Bearer",
      accessToken: DEMO_TOKEN,
      expiresIn: "15m",
    };
  }

  if (path === "/auth/verify-email" && method === "POST") {
    return { success: true, message: "Email verified." };
  }

  if (path === "/auth/resend-verification" && method === "POST") {
    return { success: true, message: "Verification email sent." };
  }

  if (path === "/auth/refresh" && method === "POST") {
    return {
      success: true,
      user: { ...DEMO_USER },
      tokenType: "Bearer",
      accessToken: DEMO_TOKEN,
      expiresIn: "15m",
    };
  }

  if (path === "/auth/logout" && method === "POST") {
    return { success: true };
  }

  if (path === "/auth/me" && method === "GET") {
    return { success: true, user: { ...DEMO_USER } };
  }

  if (path === "/wallet/account" && method === "POST") {
    mockWalletAccount = {
      accountReference: "MOCK-RESERVED-ACCOUNT",
      status: "ACTIVE",
      accounts: [
        {
          accountNumber: "0000000000",
          bankName: "Demo Bank",
        },
      ],
      createdAt: new Date().toISOString(),
    };
    return {
      success: true,
      account: { ...mockWalletAccount },
      fundingFeeNaira: 0,
    };
  }

  if (path === "/wallet/sync" && method === "POST") {
    return {
      success: true,
      checked: 0,
      credited: 0,
      alreadyCredited: 0,
      ignored: 0,
      flagged: 0,
      wallet: {
        balance: mockWalletBalance,
        currency: "NGN",
        updatedAt: DEMO_WALLET.updatedAt,
      },
    };
  }

  if (path === "/notifications" && method === "GET") {
    const query = new URLSearchParams(String(endpoint).split("?")[1] || "");
    const page = Math.max(1, Number.parseInt(query.get("page"), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(query.get("limit"), 10) || 10),
    );
    const sorted = [...mockNotifications].sort(
      (left, right) =>
        new Date(right.createdAt).getTime() -
        new Date(left.createdAt).getTime(),
    );
    return {
      success: true,
      notifications: sorted.slice((page - 1) * limit, page * limit),
      unreadCount: mockNotifications.filter((item) => !item.readAt).length,
      pagination: {
        page,
        limit,
        total: sorted.length,
        totalPages: Math.ceil(sorted.length / limit),
      },
    };
  }

  if (path === "/notifications/read-all" && method === "POST") {
    const readAt = new Date().toISOString();
    const modifiedCount = mockNotifications.filter((item) => !item.readAt).length;
    mockNotifications = mockNotifications.map((item) =>
      item.readAt ? item : { ...item, readAt },
    );
    return { success: true, modifiedCount };
  }

  const notificationReadMatch = path.match(/^\/notifications\/([^/]+)\/read$/);
  if (notificationReadMatch && method === "POST") {
    const notification = mockNotifications.find(
      (item) => item.id === notificationReadMatch[1],
    );
    if (!notification) {
      throw new ApiError({
        status: 404,
        code: "NOTIFICATION_NOT_FOUND",
        message: "Notification not found.",
      });
    }
    if (!notification.readAt) notification.readAt = new Date().toISOString();
    return { success: true, notification: { ...notification } };
  }

  if (path === "/auth/forgot-password") {
    return {
      success: true,
      message: "Mock mode: no email was sent.",
    };
  }

  if (path === "/services" && method === "GET") {
    return {
      success: true,
      services: services.map((entry) => ({
        id: entry.id,
        name: entry.name,
        category: entry.category,
        description: entry.description,
        price: entry.priceMock,
        currency: "NGN",
        enabled: isServiceAvailable(entry),
        nimc: isNimcService(entry),
        available: isServiceAvailable(entry),
        requiredRoles: Array.isArray(entry.requiredRole)
          ? entry.requiredRole
          : ["user", "staff", "admin"],
        requestable: !entry.placeholder && !entry.page,
      })),
    };
  }

  if (path === "/services/history" && method === "GET") {
    return {
      success: true,
      entries: mockHistory.map((item) => ({ ...item })),
    };
  }

  const serviceRequestsMatch = path.match(/^\/services\/([^/]+)\/requests$/);
  if (serviceRequestsMatch && method === "GET") {
    const serviceId = decodeURIComponent(serviceRequestsMatch[1]);
    const query = new URLSearchParams(String(endpoint).split("?")[1] || "");
    const page = Math.max(1, Number.parseInt(query.get("page"), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(query.get("limit"), 10) || 20),
    );
    const status = query.get("status");
    const search = (query.get("search") || "").trim().toLowerCase();
    const matchingRequests = mockHistory
      .filter((entry) => {
        if (entry.serviceId !== serviceId) return false;
        if (status === "failed") {
          if (!["rejected", "refunded"].includes(entry.status)) return false;
        } else if (status && entry.status !== status) {
          return false;
        }
        return (
          !search ||
          [entry.reference, entry.refundReference]
            .filter(Boolean)
            .some((reference) => reference.toLowerCase().includes(search))
        );
      })
      .sort(
        (left, right) =>
          new Date(right.createdAt).getTime() -
          new Date(left.createdAt).getTime(),
      );
    const total = matchingRequests.length;
    const start = (page - 1) * limit;

    return {
      success: true,
      requests: matchingRequests.slice(start, start + limit).map((entry) => ({
        reference: entry.reference || null,
        serviceName: entry.serviceName,
        status: entry.status,
        maskedInputs: entry.maskedInputs || {},
        message: entry.message || null,
        refundReference: entry.refundReference || null,
        price: entry.amount,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt || entry.createdAt,
        hasResult: Boolean(entry.result || entry.fileReference),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  if (path.startsWith("/services/") && method === "POST") {
    const serviceId = path.slice("/services/".length);
    const service = getServiceById(serviceId);
    if (!service) {
      throw new ApiError({
        status: 404,
        code: "SERVICE_NOT_FOUND",
        message: "Service not found.",
      });
    }

    if (isNimcService(service) && !isServiceAvailable(service)) {
      throw new ApiError({
        status: 403,
        code: "NIMC_LICENCE_REQUIRED",
        message: "Requires NIMC licence. NIMC Services are disabled.",
      });
    }

    const idempotencyKey =
      options.idempotencyKey ||
      options.headers?.["Idempotency-Key"] ||
      options.headers?.["idempotency-key"];

    if (!idempotencyKey) {
      throw new ApiError({
        status: 400,
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message: "Idempotency-Key header is required for service requests.",
      });
    }

    if (mockIdempotency.has(idempotencyKey)) {
      return {
        ...mockIdempotency.get(idempotencyKey),
        idempotentReplay: true,
      };
    }

    const payload = parseRequestBody(options.body);
    const inputs = payload.inputs || {};
    const validationErrors = validateServiceInputs(service.inputs, inputs);
    if (hasValidationErrors(validationErrors)) {
      throw new ApiError({
        status: 422,
        code: "VALIDATION_ERROR",
        message: "Please check the submitted details.",
        details: { fields: validationErrors },
      });
    }

    const amount = Number(service.priceMock) || 0;
    if (amount > mockWalletBalance) {
      throw new ApiError({
        status: 402,
        code: "INSUFFICIENT_BALANCE",
        message: "Insufficient wallet balance.",
      });
    }

    const balanceBefore = mockWalletBalance;
    mockWalletBalance -= amount;
    const balanceAfter = mockWalletBalance;
    const maskedInputs = maskFields(service.inputs, inputs);
    const manual = service.fulfilment === "manual";
    const providerResult = manual
      ? null
      : await executeProviderOperation(service.providerKey, inputs, {
          mockMode: true,
        });
    const now = new Date().toISOString();
    const requestId = `mock-req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const reference = `SRV-${requestId.replace(/^mock-req-/, "MOCK-").toUpperCase()}`;

    const response = {
      success: true,
      requestId,
      serviceId: service.id,
      serviceName: service.name,
      status: manual ? "pending" : "completed",
      amount,
      currency: "NGN",
      balance: balanceAfter,
      reference,
      providerReference: providerResult?.reference || null,
      maskedInputs,
      result: providerResult,
      message: manual
        ? "Request submitted and awaiting staff/admin fulfilment."
        : providerResult?.message || "Request completed.",
    };

    mockHistory = [
      {
        id: requestId,
        serviceId: service.id,
        serviceName: service.name,
        category: service.category,
        amount,
        currency: "NGN",
        status: response.status,
        reference: response.reference,
        providerReference: response.providerReference,
        refundReference: null,
        maskedInputs,
        mock: true,
        createdAt: now,
        updatedAt: now,
        completedAt: manual ? null : now,
        refundedAt: null,
        message: response.message,
        result: providerResult,
      },
      ...mockHistory,
    ];

    mockTransactions = [
      {
        id: `mock-tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: "debit",
        reason: "service_purchase",
        amount,
        currency: "NGN",
        balanceBefore,
        balanceAfter,
        status: "completed",
        reference: `MOCK-DEBIT-${requestId}`,
        serviceRequestId: requestId,
        createdAt: now,
      },
      ...mockTransactions,
    ];

    mockIdempotency.set(idempotencyKey, response);
    return response;
  }

  if (method !== "GET") {
    return {
      success: true,
      message: "Mock mode: changes are not saved to a backend.",
    };
  }

  if (path === "/wallet") {
    return {
      success: true,
      wallet: {
        balance: mockWalletBalance,
        currency: "NGN",
        updatedAt: DEMO_WALLET.updatedAt,
      },
      balance: mockWalletBalance,
      currency: "NGN",
      updatedAt: DEMO_WALLET.updatedAt,
    };
  }
  if (path === "/wallet/account") {
    return {
      success: true,
      account: mockWalletAccount ? { ...mockWalletAccount } : null,
      fundingFeeNaira: 0,
    };
  }
  if (path === "/wallet/transactions") {
    return {
      success: true,
      transactions: mockTransactions.map((item) => ({ ...item })),
    };
  }
  return {};
}
