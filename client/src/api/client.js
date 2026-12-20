import { ApiError } from "./errors.js";
import * as defaultTokenStore from "./tokenStore.js";

const NO_REFRESH_PATHS = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
]);

const normalizeHeaders = (headers) => {
  if (!headers) return {};
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    const result = {};
    headers.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }
  return { ...headers };
};

const hasHeader = (headers, name) =>
  Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase());

const parseJson = async (response) => {
  try {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  } catch {
    return null;
  }
};

const toRequestError = (response, data) => {
  const payload = data?.error || {};
  return new ApiError({
    status: response.status,
    code: payload.code || `HTTP_${response.status}`,
    message:
      payload.message ||
      data?.message ||
      `Request failed with status ${response.status}.`,
    details: payload.details,
    data,
  });
};

export const createApiClient = ({
  baseUrl = "",
  fetchImpl = (...args) => fetch(...args),
  tokenStore = defaultTokenStore,
} = {}) => {
  const normalizedBase = String(baseUrl || "").replace(/\/+$/, "");
  let refreshPromise = null;

  const refreshTokens = async () => {
    if (!refreshPromise) {
      refreshPromise = (async () => {
        const refreshToken = tokenStore.getRefreshToken?.();
        if (!refreshToken) {
          throw new ApiError({
            status: 401,
            code: "SESSION_EXPIRED",
            message: "Your session has expired. Please log in again.",
          });
        }

        let response;
        try {
          response = await fetchImpl(`${normalizedBase}/auth/refresh`, {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ refreshToken }),
          });
        } catch {
          throw new ApiError({
            status: 0,
            code: "NETWORK_ERROR",
            message: "Unable to reach the server. Please try again.",
          });
        }

        const data = await parseJson(response);
        if (!response.ok || !data?.accessToken) {
          const payload = data?.error || {};
          throw new ApiError({
            status: response.status || 401,
            code: payload.code || "INVALID_REFRESH_TOKEN",
            message:
              payload.message || "Your session has expired. Please log in again.",
            details: payload.details,
            data,
          });
        }

        tokenStore.setTokens?.({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken || refreshToken,
        });
        return data;
      })().finally(() => {
        refreshPromise = null;
      });
    }
    return refreshPromise;
  };

  const request = async (path, options = {}) => {
    const {
      method = "GET",
      body,
      headers: rawHeaders,
      auth = true,
      idempotencyKey,
      retried = false,
      ...rest
    } = options;

    const endpoint = String(path || "").startsWith("/")
      ? String(path)
      : `/${path}`;
    const url = `${normalizedBase}${endpoint}`;
    const headers = normalizeHeaders(rawHeaders);

    if (!hasHeader(headers, "Accept")) {
      headers.Accept = "application/json";
    }
    if (idempotencyKey && !hasHeader(headers, "Idempotency-Key")) {
      headers["Idempotency-Key"] = idempotencyKey;
    }
    if (auth && !hasHeader(headers, "Authorization")) {
      const token = tokenStore.getAccessToken?.();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    let requestBody;
    if (body !== undefined && body !== null) {
      const isFormData =
        typeof FormData !== "undefined" && body instanceof FormData;
      if (isFormData) {
        requestBody = body;
      } else if (typeof body === "string") {
        requestBody = body;
      } else {
        requestBody = JSON.stringify(body);
        if (!hasHeader(headers, "Content-Type")) {
          headers["Content-Type"] = "application/json";
        }
      }
    }

    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: requestBody,
        ...rest,
      });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      throw new ApiError({
        status: 0,
        code: "NETWORK_ERROR",
        message: "Unable to reach the server. Please try again.",
      });
    }

    const data = await parseJson(response);

    if (response.status === 401 && auth && !retried) {
      const pathName = endpoint.split("?")[0];
      const canRefresh =
        !NO_REFRESH_PATHS.has(pathName) &&
        Boolean(tokenStore.getRefreshToken?.());

      if (canRefresh) {
        try {
          await refreshTokens();
        } catch (refreshError) {
          tokenStore.clearTokens?.();
          tokenStore.emitSessionExpired?.();
          throw new ApiError({
            status: 401,
            code: "SESSION_EXPIRED",
            message:
              refreshError?.message ||
              "Your session has expired. Please log in again.",
            data,
          });
        }
        return request(endpoint, { ...options, retried: true });
      }
    }

    if (!response.ok) {
      throw toRequestError(response, data);
    }

    return data;
  };

  return {
    request,
    refreshTokens,
    get: (path, options = {}) => request(path, { ...options, method: "GET" }),
    post: (path, body, options = {}) =>
      request(path, { ...options, method: "POST", body }),
    put: (path, body, options = {}) =>
      request(path, { ...options, method: "PUT", body }),
    patch: (path, body, options = {}) =>
      request(path, { ...options, method: "PATCH", body }),
    del: (path, options = {}) => request(path, { ...options, method: "DELETE" }),
  };
};
