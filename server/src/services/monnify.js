import { AppError } from "../utils/errors.js";

const AUTH_PATH = "/api/v1/auth/login";
const RESERVED_ACCOUNTS_PATH = "/api/v2/bank-transfer/reserved-accounts";
const RESERVED_ACCOUNT_TRANSACTIONS_PATH =
  "/api/v1/bank-transfer/reserved-accounts/transactions";
const TRANSACTION_QUERY_PATH = "/api/v2/merchant/transactions/query";
const TOKEN_RENEWAL_BUFFER_MS = 60_000;

const readJson = async (response) => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

const monnifyError = (code = "MONNIFY_REQUEST_FAILED") =>
  new AppError(
    502,
    code,
    "The reserved account provider could not complete the request.",
  );

const safeProviderCode = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value)
    ? value
    : null;

export class MonnifyClient {
  constructor({
    apiKey,
    secretKey,
    contractCode,
    baseUrl = "https://sandbox.monnify.com",
    fetchImpl = (...args) => fetch(...args),
    now = () => Date.now(),
    logger,
  }) {
    this.apiKey = apiKey;
    this.secretKey = secretKey;
    this.contractCode = contractCode;
    this.baseUrl = String(baseUrl).replace(/\/+$/, "");
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.logger = logger;
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.tokenPromise = null;
  }

  get configured() {
    return Boolean(this.apiKey && this.secretKey && this.contractCode);
  }

  async getAccessToken() {
    if (
      this.accessToken &&
      this.now() < this.tokenExpiresAt - TOKEN_RENEWAL_BUFFER_MS
    ) {
      return this.accessToken;
    }

    if (!this.tokenPromise) {
      this.tokenPromise = this.fetchAccessToken().finally(() => {
        this.tokenPromise = null;
      });
    }
    return this.tokenPromise;
  }

  async fetchAccessToken() {
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${AUTH_PATH}`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(
            `${this.apiKey}:${this.secretKey}`,
          ).toString("base64")}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      });
    } catch {
      throw monnifyError("MONNIFY_AUTH_UNAVAILABLE");
    }

    const data = await readJson(response);
    const accessToken = data?.responseBody?.accessToken;
    const expiresIn = Number(data?.responseBody?.expiresIn);
    if (
      !response.ok ||
      data?.requestSuccessful !== true ||
      typeof accessToken !== "string" ||
      !accessToken ||
      !Number.isFinite(expiresIn) ||
      expiresIn <= 0
    ) {
      throw monnifyError("MONNIFY_AUTH_FAILED");
    }

    this.accessToken = accessToken;
    this.tokenExpiresAt = this.now() + expiresIn * 1000;
    return this.accessToken;
  }

  async request(path, { method, body }, retryAfterUnauthorized = true) {
    const token = await this.getAccessToken();
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw monnifyError("MONNIFY_REQUEST_UNAVAILABLE");
    }

    if (response.status === 401 && retryAfterUnauthorized) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
      await this.getAccessToken();
      return this.request(path, { method, body }, false);
    }

    const data = await readJson(response);
    if (!response.ok || data?.requestSuccessful !== true) {
      this.logger?.warn("Monnify request was rejected", {
        method,
        endpoint: path.split("?")[0],
        httpStatus: response.status,
        providerCode: safeProviderCode(data?.responseCode),
        requestSuccessful: data?.requestSuccessful === true,
      });
      const error = monnifyError("MONNIFY_REQUEST_FAILED");
      error.providerRejected =
        (response.status >= 400 && response.status < 500) ||
        (response.ok && data?.requestSuccessful === false);
      throw error;
    }
    return data.responseBody;
  }

  createReservedAccount({
    accountReference,
    accountName,
    customerEmail,
    customerName,
    bvn,
    nin,
  }) {
    return this.request(RESERVED_ACCOUNTS_PATH, {
      method: "POST",
      body: {
        accountReference,
        accountName,
        currencyCode: "NGN",
        contractCode: this.contractCode,
        customerEmail,
        customerName,
        ...(bvn ? { bvn } : {}),
        ...(nin ? { nin } : {}),
        getAllAvailableBanks: true,
      },
    });
  }

  listReservedAccountTransactions(accountReference, page, size) {
    const query = new URLSearchParams({
      accountReference,
      page: String(page),
      size: String(size),
    });
    return this.request(
      `${RESERVED_ACCOUNT_TRANSACTIONS_PATH}?${query.toString()}`,
      { method: "GET" },
    );
  }

  verifyTransaction(transactionReference) {
    const query = new URLSearchParams({ transactionReference });
    return this.request(`${TRANSACTION_QUERY_PATH}?${query.toString()}`, {
      method: "GET",
    });
  }
}
