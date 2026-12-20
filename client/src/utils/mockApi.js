/**
 * Obviously fake data used only when VITE_USE_MOCK=true.
 * Nothing in this file is real customer, account, or financial data.
 */

export const DEMO_TOKEN = "demo-token-not-a-real-credential";

export const DEMO_USER = Object.freeze({
  _id: "demo-user-001",
  name: "Demo Admin",
  username: "demo-admin",
  email: "demo@dosaclick.local",
  role: "superadmin",
  isFirstLogin: false,
  notifications: true,
});

const demoTeam = [
  {
    _id: "demo-staff-001",
    username: "demo-manager",
    email: "demo.manager@dosaclick.local",
    role: "arena_manager",
    staffRole: "manager",
    createdAt: "2026-01-01T09:00:00.000Z",
  },
  {
    _id: "demo-staff-002",
    username: "demo-coordinator",
    email: "demo.coordinator@dosaclick.local",
    role: "arena_staff",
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

export const SERVICE_HISTORY_STORAGE_KEY = "dosaclick_service_history";

let mockWalletBalance = DEMO_WALLET.balance;

const readServiceHistory = () => {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(SERVICE_HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeServiceHistory = (entries) => {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SERVICE_HISTORY_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Storage is unavailable; mock history stays in memory only.
  }
};

export const resetMockState = () => {
  mockWalletBalance = DEMO_WALLET.balance;
  writeServiceHistory([]);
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

const demoWalletTransactions = [
  {
    _id: "demo-tx-101",
    title: "Data bundle — Demo 2GB",
    amount: 1500,
    status: "completed",
    createdAt: "2026-01-05T08:30:00.000Z",
  },
  {
    _id: "demo-tx-102",
    title: "Airtime top-up — Sample",
    amount: 500,
    status: "pending",
    createdAt: "2026-01-04T16:10:00.000Z",
  },
  {
    _id: "demo-tx-103",
    title: "Wallet funding — Fake deposit",
    amount: 10000,
    status: "completed",
    createdAt: "2026-01-03T11:00:00.000Z",
  },
];

const withQuery = (endpoint) => String(endpoint).split("?")[0];

export async function mockRequest(endpoint, options = {}) {
  const path = withQuery(endpoint);
  const method = (options.method || "GET").toUpperCase();

  if (path === "/auth/login" && method === "POST") {
    return { user: { ...DEMO_USER }, token: DEMO_TOKEN };
  }

  if (path === "/auth/forgot-password") {
    return {
      success: true,
      message: "Mock mode: no email was sent.",
    };
  }

  if (method !== "GET") {
    if (path === "/wallet/debit" && method === "POST") {
      const payload = parseRequestBody(options.body);
      const amount = Number(payload.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { success: false, message: "Invalid debit amount." };
      }
      if (amount > mockWalletBalance) {
        return { success: false, message: "Insufficient wallet balance." };
      }
      mockWalletBalance -= amount;
      return {
        success: true,
        mock: true,
        debited: amount,
        balance: mockWalletBalance,
        reference: `MOCK-DEBIT-${Date.now()}`,
        message: "Mock mode: fake wallet debit only.",
      };
    }
    if (path === "/service-history" && method === "POST") {
      const payload = parseRequestBody(options.body);
      const entry = {
        ...payload,
        _id: `mock-history-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: payload.createdAt || new Date().toISOString(),
      };
      const existing = readServiceHistory();
      writeServiceHistory([entry, ...existing]);
      return { success: true, mock: true, entry };
    }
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
    return { ...DEMO_WALLET, balance: mockWalletBalance };
  }
  if (path === "/wallet/transactions") {
    return demoWalletTransactions.map((item) => ({ ...item }));
  }
  if (path === "/service-history") {
    return readServiceHistory().map((item) => ({ ...item }));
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
