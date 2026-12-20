const LEGACY_REFRESH_TOKEN_KEY = "dosaclick_refresh_token";

let accessToken = null;
const sessionExpiredListeners = new Set();

const clearLegacyRefreshToken = () => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    }
  } catch {
    // Storage can be unavailable in private mode or tests.
  }
};

clearLegacyRefreshToken();

export const getAccessToken = () => accessToken;

export const setAccessToken = (token) => {
  accessToken = token || null;
};

export const setTokens = ({ accessToken: access } = {}) => {
  clearLegacyRefreshToken();
  if (access !== undefined) setAccessToken(access);
};

export const clearTokens = () => {
  accessToken = null;
  clearLegacyRefreshToken();
};

export const subscribeSessionExpired = (listener) => {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
};

export const emitSessionExpired = () => {
  sessionExpiredListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // A listener failure must not break other subscribers.
    }
  });
};
