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
export const DEMO_REFRESH_TOKEN = "demo-refresh-token-not-a-real-credential";

export const DEMO_USER = Object.freeze({
  id: "demo-user-001",
  name: "Demo Admin",
  email: "demo@dosaclick.local",
  role: "admin",
  createdAt: "2026-01-01T09:00:00.000Z",
});

const demoTeam = [
  {
    _id: "demo-staff-001",
    username: "demo-staff-lead",
    email: "demo.lead@dosaclick.local",
    role: "staff",
    staffRole: "manager",
    createdAt: "2026-01-01T09:00:00.000Z",
  },
  {
    _id: "demo-staff-002",
    username: "demo-coordinator",
    email: "demo.coordinator@dosaclick.local",
    role: "staff",
    staffRole: "staff",
    createdAt: "2026-01-02T10:00:00.000Z",
  },
];

const demoManagers = [
  {
    _id: "demo-manager-001",
    username: "demo-manager",
    name: "Demo Manager",
    email: "demo.manager@dosaclick.local",
    phone: "000-000-0000",
    createdAt: "2026-01-01T09:00:00.000Z",
  },
  {
    _id: "demo-manager-002",
    username: "sample-manager",
    name: "Sample Manager",
    email: "sample.manager@dosaclick.local",
    phone: "000-000-0001",
    createdAt: "2026-01-03T11:30:00.000Z",
  },
];

const demoPasswords = [
  {
    _id: "demo-pass-001",
    username: "demo-manager",
    email: "demo.manager@dosaclick.local",
    password: "DEMO-PASSWORD-NOT-REAL",
    status: "active",
    createdAt: "2026-01-01T09:05:00.000Z",
  },
  {
    _id: "demo-pass-002",
    username: "sample-manager",
    email: "sample.manager@dosaclick.local",
    password: "SAMPLE-PASSWORD-NOT-REAL",
    status: "sent",
    createdAt: "2026-01-03T11:45:00.000Z",
  },
];

const demoTransactions = [
  {
    _id: "demo-tx-001",
    paymentId: "DEMO-REF-001",
    amount: 25000,
    status: "pending",
    performedBy: {
      username: "Demo Manager",
      email: "demo.manager@dosaclick.local",
      bankDetails: {
        bankName: "Demo Bank (fake)",
        accountNumber: "0000000000",
        accountName: "Demo Manager",
      },
    },
    createdAt: "2026-01-04T12:00:00.000Z",
  },
  {
    _id: "demo-tx-002",
    paymentId: "DEMO-REF-002",
    amount: 12000,
    status: "completed",
    performedBy: {
      username: "Sample Manager",
      email: "sample.manager@dosaclick.local",
    },
    createdAt: "2026-01-02T15:30:00.000Z",
  },
];

const demoNotifications = [
  {
    id: "demo-notification-001",
    type: "system",
    title: "Mock notification",
    message: "This is obviously fake demo data.",
    priority: "low",
    isRead: false,
    createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
  },
  {
    id: "demo-notification-002",
    type: "reminder",
    title: "Sample reminder",
    message: "No real account activity is shown in mock mode.",
    priority: "medium",
    isRead: false,
    createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  },
];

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

let mockWalletBalance = DEMO_WALLET.balance;
let mockTransactions = [...INITIAL_DEMO_TRANSACTIONS];
let mockHistory = [];
const mockIdempotency = new Map();

export const resetMockState = () => {
  mockWalletBalance = DEMO_WALLET.balance;
  mockTransactions = [...INITIAL_DEMO_TRANSACTIONS];
  mockHistory = [];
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
      refreshToken: DEMO_REFRESH_TOKEN,
      expiresIn: "15m",
    };
  }

  if (path === "/auth/refresh" && method === "POST") {
    return {
      success: true,
      user: { ...DEMO_USER },
      tokenType: "Bearer",
      accessToken: DEMO_TOKEN,
      refreshToken: DEMO_REFRESH_TOKEN,
      expiresIn: "15m",
    };
  }

  if (path === "/auth/logout" && method === "POST") {
    return { success: true };
  }

  if (path === "/auth/me" && method === "GET") {
    return { success: true, user: { ...DEMO_USER } };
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
    const providerResult = await executeProviderOperation(
      service.providerKey,
      inputs,
      { mockMode: true },
    );
    const now = new Date().toISOString();
    const requestId = `mock-req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const response = {
      success: true,
      requestId,
      serviceId: service.id,
      serviceName: service.name,
      status: "completed",
      amount,
      currency: "NGN",
      balance: balanceAfter,
      reference: providerResult.reference,
      maskedInputs,
      result: providerResult,
    };

    mockHistory = [
      {
        id: requestId,
        serviceId: service.id,
        serviceName: service.name,
        category: service.category,
        amount,
        currency: "NGN",
        status: "completed",
        reference: providerResult.reference,
        refundReference: null,
        maskedInputs,
        mock: true,
        createdAt: now,
        completedAt: now,
        refundedAt: null,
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
    if (path.includes("/transactions/") && path.endsWith("/approve")) {
      return {
        success: true,
        transaction: { status: "completed" },
        message: "Mock mode: approval recorded locally only.",
      };
    }
    if (path.includes("/transactions/") && path.endsWith("/reject")) {
      return {
        success: true,
        transaction: { status: "failed" },
        message: "Mock mode: rejection recorded locally only.",
      };
    }
    if (path === "/superadmin/create-manager") {
      return {
        success: true,
        credentials: {
          email: "demo.new.manager@dosaclick.local",
          password: "DEMO-PASSWORD-NOT-REAL",
        },
      };
    }
    return {
      success: true,
      message: "Mock mode: changes are not saved to a backend.",
    };
  }

  if (path === "/users/get-manager-staff") {
    return demoTeam.map((item) => ({ ...item }));
  }
  if (path === "/users/get-managers") {
    return demoManagers.map((item) => ({ ...item }));
  }
  if (path.startsWith("/users/get/")) {
    return { data: { ...DEMO_USER } };
  }
  if (path === "/superadmin/passwords") {
    return { passwords: demoPasswords.map((item) => ({ ...item })) };
  }
  if (path === "/superadmin/transactions") {
    return demoTransactions.map((item) => ({ ...item }));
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
  if (path === "/wallet/transactions") {
    return {
      success: true,
      transactions: mockTransactions.map((item) => ({ ...item })),
    };
  }
  if (path.startsWith("/notifications/")) {
    return {
      notifications: demoNotifications.map((item) => ({ ...item })),
      unreadCount: demoNotifications.filter((item) => !item.isRead).length,
      pagination: { pages: 1 },
    };
  }

  return {};
}
