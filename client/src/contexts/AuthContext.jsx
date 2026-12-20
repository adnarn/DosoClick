import { createContext, useCallback, useContext, useEffect, useState } from "react";
import PropTypes from "prop-types";
import { toast } from "react-toastify";

import { useApi } from "./ApiContext";
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setTokens,
  subscribeSessionExpired,
} from "@/api/tokenStore";

export const AuthContext = createContext(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [error, setError] = useState(null);
  const { get, post, refreshTokens, mockMode } = useApi();

  // Restore a session on page load using the persisted refresh token. The
  // access token itself is only ever kept in memory by tokenStore.
  // Calling apiClient.refreshTokens() deduplicates concurrent refreshes (e.g.
  // under React StrictMode) so a rotating refresh token is only used once.
  useEffect(() => {
    let cancelled = false;

    const restoreSession = async () => {
      const refreshToken = getRefreshToken();
      if (!refreshToken && !getAccessToken()) {
        if (!cancelled) setInitializing(false);
        return;
      }

      try {
        let user = null;
        if (getAccessToken()) {
          const me = await get("/auth/me");
          user = me?.user || null;
        } else {
          const response = await refreshTokens();
          if (cancelled) return;
          if (response?.accessToken) {
            setTokens({
              accessToken: response.accessToken,
              refreshToken: response.refreshToken || refreshToken,
            });
          }
          user = response?.user || null;
          if (!user) {
            const me = await get("/auth/me");
            user = me?.user || null;
          }
        }
        if (!cancelled) setCurrentUser(user);
      } catch {
        clearTokens();
        if (!cancelled) setCurrentUser(null);
      } finally {
        if (!cancelled) setInitializing(false);
      }
    };

    restoreSession();

    const unsubscribe = subscribeSessionExpired(() => {
      clearTokens();
      if (!cancelled) setCurrentUser(null);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [get, refreshTokens]);

  const login = useCallback(
    async (credentials) => {
      setLoading(true);
      setError(null);
      try {
        const response = await post("/auth/login", credentials, {
          auth: false,
        });
        if (response?.accessToken && response?.user) {
          setTokens({
            accessToken: response.accessToken,
            refreshToken: response.refreshToken,
          });
          setCurrentUser(response.user);
          toast.success(
            mockMode
              ? "Logged in with mock demo data. No backend was contacted."
              : "Login successful!",
          );
          return { success: true };
        }
        throw new Error(response?.message || "Login failed.");
      } catch (err) {
        const message = err?.message || "Login failed.";
        setError(message);
        toast.error(message);
        return { success: false, message };
      } finally {
        setLoading(false);
      }
    },
    [mockMode, post],
  );

  const register = useCallback(
    async (credentials) => {
      setLoading(true);
      setError(null);
      try {
        const response = await post("/auth/register", credentials, {
          auth: false,
        });
        if (response?.accessToken && response?.user) {
          setTokens({
            accessToken: response.accessToken,
            refreshToken: response.refreshToken,
          });
          setCurrentUser(response.user);
          toast.success(
            mockMode
              ? "Account created with mock demo data. No backend was contacted."
              : "Account created successfully!",
          );
          return { success: true };
        }
        throw new Error(response?.message || "Registration failed.");
      } catch (err) {
        const message = err?.message || "Registration failed.";
        setError(message);
        toast.error(message);
        return { success: false, message };
      } finally {
        setLoading(false);
      }
    },
    [mockMode, post],
  );

  const logout = useCallback(async () => {
    const refreshToken = getRefreshToken();
    try {
      if (refreshToken) {
        await post("/auth/logout", { refreshToken });
      }
    } catch {
      // Clear the local session even if the server could not revoke the token.
    } finally {
      clearTokens();
      setCurrentUser(null);
      toast.info("Signed out.");
    }
  }, [post]);

  const updateUser = useCallback((updatedUserData) => {
    setCurrentUser(updatedUserData);
  }, []);

  const value = {
    currentUser,
    loading,
    initializing,
    error,
    mockMode,
    login,
    register,
    logout,
    updateUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

AuthProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default AuthContext;
