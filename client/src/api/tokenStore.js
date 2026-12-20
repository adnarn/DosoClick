export const REFRESH_TOKEN_KEY = "dosaclick_refresh_token";

// Access tokens live in memory only. Refresh tokens are persisted so a page
// reload can call POST /auth/refresh to obtain a new access token.
let accessToken = null;
let memoryRefreshToken = null;
const sessionExpiredListeners = new Set();

const getStorage = () => {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // Storage can be unavailable in private mode or tests.
  }
  return null;
};

export const getAccessToken = () => accessToken;

export const setAccessToken = (token) => {
  accessToken = token || null;
};

export const getRefreshToken = () => {
  const storage = getStorage();
  if (!storage) return memoryRefreshToken;
  try {
    return storage.getItem(REFRESH_TOKEN_KEY) || null;
  } catch {
    return memoryRefreshToken;
  }
};

export const setRefreshToken = (token) => {
  memoryRefreshToken = token || null;
  const storage = getStorage();
  if (!storage) return;
  try {
    if (token) {
      storage.setItem(REFRESH_TOKEN_KEY, token);
    } else {
      storage.removeItem(REFRESH_TOKEN_KEY);
    }
  } catch {
    // Fall back to the in-memory copy when storage writes fail.
  }
};

export const setTokens = ({ accessToken: access, refreshToken: refresh } = {}) => {
  if (access !== undefined) setAccessToken(access);
  if (refresh !== undefined) setRefreshToken(refresh);
};

export const clearTokens = () => {
  accessToken = null;
  setRefreshToken(null);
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
