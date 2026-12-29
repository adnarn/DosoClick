/**
 * Single source of truth for service fulfilment mode.
 *
 * - "auto": the provider adapter is called at submit time.
 * - "stock": one preloaded stock item (e.g. a WAEC/NECO PIN or token) is
 *   reserved and sold atomically at submit time.
 * - "manual": the request is saved as pending after the wallet debit and waits
 *   for staff/admin completion or rejection (with automatic refund).
 */
export const AUTO_SERVICE_IDS = Object.freeze([
  "nin-verification",
  "nin-verification-v2",
  "nin-verification-v3",
  "bvn-verification",
]);

export const STOCK_SERVICE_IDS = Object.freeze([
  "waec-checker-pin",
  "waec-verification-pin",
  "neco-token",
  "neco-everify-pin",
]);

export const isAutoService = (serviceId) =>
  AUTO_SERVICE_IDS.includes(serviceId);

export const isStockService = (serviceId) =>
  STOCK_SERVICE_IDS.includes(serviceId);

export const getServiceFulfilment = (serviceId) => {
  if (isAutoService(serviceId)) return "auto";
  if (isStockService(serviceId)) return "stock";
  return "manual";
};
