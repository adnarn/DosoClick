import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import PropTypes from "prop-types";
import { toast } from "react-toastify";

import { useApi } from "./ApiContext";
import {
  clearTokens,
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
  const [initializationError, setInitializationError] = useState(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [error, setError] = useState(null);
  const authGeneration = useRef(0);
  const { get, post, refreshTokens, mockMode } = useApi();

  useEffect(() => {
    let cancelled = false;
    const generation = authGeneration.current;
    const isCurrentAttempt = () =>
      !cancelled && generation === authGeneration.current;

    const restoreSession = async () => {
      try {
        setInitializationError(null);
        const response = await refreshTokens();
        if (!isCurrentAttempt()) return;

        if (response?.accessToken) {
          setTokens({ accessToken: response.accessToken });
        }

        let user = response?.user || null;
        if (!user && response?.accessToken) {
          const me = await get("/auth/me");
          user = me?.user || null;
        }
        if (!user) throw new Error("Session restoration returned no user.");
        if (isCurrentAttempt()) setCurrentUser(user);
      } catch (restoreError) {
        if (!isCurrentAttempt()) return;
        clearTokens();
        setCurrentUser(null);
        if (restoreError?.status !== 401) {
          setInitializationError(restoreError);
        }
      } finally {
        if (isCurrentAttempt()) setInitializing(false);
      }
    };

    setInitializing(true);
    restoreSession();

    const unsubscribe = subscribeSessionExpired(() => {
      clearTokens();
      if (!cancelled) setCurrentUser(null);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [get, refreshTokens, restoreAttempt]);

  const login = useCallback(
    async (credentials) => {
      authGeneration.current += 1;
      setInitializing(false);
      setInitializationError(null);
      setLoading(true);
      setError(null);
      try {
        const response = await post("/auth/login", credentials, {
          auth: false,
        });
        if (response?.accessToken && response?.user) {
          setTokens({
            accessToken: response.accessToken,
          });
          setInitializationError(null);
          setCurrentUser(response.user);
          const needsEmailVerification =
            response.user.role === "user" &&
            response.user.emailVerified === false;
          toast.success(
            mockMode
              ? "Logged in with mock demo data. No backend was contacted."
              : needsEmailVerification
                ? "Please verify your email to continue."
                : "Login successful!",
          );
          return {
            success: true,
            user: response.user,
            needsEmailVerification,
          };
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
      authGeneration.current += 1;
      setInitializing(false);
      setInitializationError(null);
      setLoading(true);
      setError(null);
      try {
        const response = await post("/auth/register", credentials, {
          auth: false,
        });
        if (response?.accessToken && response?.user) {
          setTokens({
            accessToken: response.accessToken,
          });
          setInitializationError(null);
          setCurrentUser(response.user);
          const needsEmailVerification = response.user.emailVerified === false;
          toast.success(
            mockMode
              ? "Account created with mock demo data. No backend was contacted."
              : needsEmailVerification
                ? "Account created. Check your email to verify your address."
                : "Account created successfully!",
          );
          return {
            success: true,
            user: response.user,
            needsEmailVerification,
          };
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
    authGeneration.current += 1;
    try {
      await post("/auth/logout", {});
    } catch {
      // Clear the local session even if the server could not revoke the token.
    } finally {
      clearTokens();
      setCurrentUser(null);
      setInitializationError(null);
      toast.info("Signed out.");
    }
  }, [post]);

  const retrySessionRestore = useCallback(() => {
    setInitializationError(null);
    setInitializing(true);
    setRestoreAttempt((attempt) => attempt + 1);
  }, []);

  const updateUser = useCallback((updatedUserData) => {
    setCurrentUser(updatedUserData);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const response = await get("/auth/me");
      if (response?.user) {
        setCurrentUser(response.user);
        return response.user;
      }
    } catch {
      // Keep the existing user state; callers can fall back to cached data.
    }
    return null;
  }, [get]);

  const value = {
    currentUser,
    loading,
    initializing,
    initializationError,
    error,
    mockMode,
    login,
    register,
    logout,
    retrySessionRestore,
    updateUser,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

AuthProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default AuthContext;
