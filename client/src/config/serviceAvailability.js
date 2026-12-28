import { useSyncExternalStore } from "react";

/**
 * Server-driven service availability store.
 *
 * The backend decides which services are enabled (for example which NIMC
 * services are listed in ENABLED_NIMC_SERVICES) and returns that per service
 * from GET /services. The client never enables a locked service on its own.
 * When availability has not loaded yet, every NIMC service stays locked.
 */

const EMPTY_SNAPSHOT = Object.freeze({
  loaded: false,
  loading: false,
  error: null,
  services: Object.freeze({}),
});

let state = EMPTY_SNAPSHOT;
let inflight = null;
const listeners = new Set();

const emit = (next) => {
  state = next;
  for (const listener of listeners) {
    listener();
  }
};

const normalizeEntry = (entry) => ({
  id: entry.id,
  name: entry.name || entry.id,
  category: entry.category || null,
  enabled: Boolean(entry.enabled),
  available:
    entry.available !== undefined ? Boolean(entry.available) : Boolean(entry.enabled),
  disabledReason: entry.disabledReason || null,
  nimc: Boolean(entry.nimc),
  price: entry.price !== undefined ? Number(entry.price) : null,
  currency: entry.currency || "NGN",
  fulfilment: entry.fulfilment || null,
  requestable: entry.requestable !== undefined ? Boolean(entry.requestable) : null,
  bulk: entry.bulk && typeof entry.bulk === "object" ? entry.bulk : null,
});

export const subscribeServiceAvailability = (listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getServiceAvailabilitySnapshot = () => state;

const normalizeMap = (entries) => {
  const map = {};
  if (entries && !Array.isArray(entries) && typeof entries === "object") {
    for (const [id, entry] of Object.entries(entries)) {
      if (entry && typeof entry === "object") {
        map[id] = normalizeEntry({ ...entry, id: entry.id || id });
      }
    }
    return map;
  }
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry && typeof entry === "object" && entry.id) {
      map[entry.id] = normalizeEntry(entry);
    }
  }
  return map;
};

/**
 * Seed availability, typically from GET /services or from tests/mock mode.
 * Accepts either the raw `data.services` array or a map keyed by service id.
 */
export const setServiceAvailability = (entries, { loaded = true } = {}) => {
  emit({
    loaded,
    loading: false,
    error: null,
    services: normalizeMap(entries),
  });
  return state;
};

export const resetServiceAvailability = () => {
  inflight = null;
  emit(EMPTY_SNAPSHOT);
};

/**
 * Fetch per-service availability from the server. Concurrent calls share one
 * request. Results are cached until `force` is set or the store is reset.
 */
export const loadServiceAvailability = (get, { force = false } = {}) => {
  if (typeof get !== "function") return Promise.resolve(state);
  if (inflight) return inflight;
  if (state.loaded && !force) return Promise.resolve(state);

  emit({ ...state, loading: true, error: null });

  inflight = Promise.resolve()
    .then(() => get("/services"))
    .then((data) => {
      const services = Array.isArray(data?.services) ? data.services : [];
      emit({
        loaded: true,
        loading: false,
        error: null,
        services: normalizeMap(services),
      });
      return state;
    })
    .catch((error) => {
      emit({
        ...state,
        loaded: true,
        loading: false,
        error: error?.message || "Unable to load service availability.",
      });
      return state;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
};

export const useServiceAvailability = () =>
  useSyncExternalStore(
    subscribeServiceAvailability,
    getServiceAvailabilitySnapshot,
    getServiceAvailabilitySnapshot,
  );
