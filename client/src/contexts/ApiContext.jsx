import { createContext, useCallback, useContext, useMemo, useState } from "react";
import PropTypes from "prop-types";

import { createApiClient } from "@/api/client";
import { ApiError } from "@/api/errors";
import { mockRequest } from "@/utils/mockApi";

const ApiContext = createContext();

const isMockMode = () =>
  String(import.meta.env?.VITE_USE_MOCK ?? "false").trim().toLowerCase() ===
  "true";

const getApiBaseUrl = () =>
  String(import.meta.env?.VITE_API_URL || "")
    .trim()
    .replace(/\/+$/, "");

export const useApi = () => {
  const context = useContext(ApiContext);
  if (!context) {
    throw new Error("useApi must be used within an ApiProvider");
  }
  return context;
};

export const ApiProvider = ({ children }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const mockMode = isMockMode();
  const apiBaseUrl = getApiBaseUrl();
  const apiClient = useMemo(
    () => createApiClient({ baseUrl: apiBaseUrl }),
    [apiBaseUrl],
  );

  const fetchData = useCallback(
    async (endpoint, options = {}) => {
      setLoading(true);
      setError(null);
      try {
        if (mockMode) {
          return await mockRequest(endpoint, options);
        }

        if (!apiBaseUrl) {
          throw new ApiError({
            status: 0,
            code: "API_NOT_CONFIGURED",
            message:
              "API is not configured. Set VITE_API_URL in client/.env or enable mock mode with VITE_USE_MOCK=true.",
          });
        }

        return await apiClient.request(endpoint, options);
      } catch (err) {
        if (err?.name === "AbortError") throw err;
        setError(err?.message || "Request failed.");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [apiBaseUrl, apiClient, mockMode],
  );

  const get = useCallback(
    (endpoint, options = {}) =>
      fetchData(endpoint, { ...options, method: "GET" }),
    [fetchData],
  );
  const getBlob = useCallback(
    async (endpoint, options = {}) => {
      setLoading(true);
      setError(null);
      try {
        if (mockMode) {
          return await mockRequest(endpoint, {
            ...options,
            method: "GET",
            responseType: "blob",
          });
        }
        if (!apiBaseUrl) {
          throw new ApiError({
            status: 0,
            code: "API_NOT_CONFIGURED",
            message:
              "API is not configured. Set VITE_API_URL in client/.env or enable mock mode with VITE_USE_MOCK=true.",
          });
        }
        return await apiClient.requestBlob(endpoint, {
          ...options,
          method: "GET",
        });
      } catch (err) {
        if (err?.name === "AbortError") throw err;
        setError(err?.message || "Request failed.");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [apiBaseUrl, apiClient, mockMode],
  );
  const post = useCallback(
    (endpoint, body, options = {}) =>
      fetchData(endpoint, { ...options, method: "POST", body }),
    [fetchData],
  );
  const put = useCallback(
    (endpoint, body, options = {}) =>
      fetchData(endpoint, { ...options, method: "PUT", body }),
    [fetchData],
  );
  const patch = useCallback(
    (endpoint, body, options = {}) =>
      fetchData(endpoint, { ...options, method: "PATCH", body }),
    [fetchData],
  );
  const del = useCallback(
    (endpoint, options = {}) =>
      fetchData(endpoint, { ...options, method: "DELETE" }),
    [fetchData],
  );

  const refreshTokens = useCallback(async () => {
    if (mockMode) {
      return mockRequest("/auth/refresh", { method: "POST" });
    }
    if (!apiBaseUrl) {
      throw new ApiError({
        status: 0,
        code: "API_NOT_CONFIGURED",
        message:
          "API is not configured. Set VITE_API_URL in client/.env or enable mock mode with VITE_USE_MOCK=true.",
      });
    }
    return apiClient.refreshTokens();
  }, [apiBaseUrl, apiClient, mockMode]);

  const value = useMemo(
    () => ({
      loading,
      error,
      mockMode,
      apiConfigured: Boolean(apiBaseUrl),
      apiBaseUrl,
      get,
      getBlob,
      post,
      put,
      patch,
      del,
      refreshTokens,
    }),
    [apiBaseUrl, del, error, get, getBlob, loading, mockMode, patch, post, put, refreshTokens],
  );

  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
};

ApiProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default ApiContext;
