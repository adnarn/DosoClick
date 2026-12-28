/**
 * Single source of truth for service fulfilment mode.
 *
 * Only these service ids may be fulfilled automatically by calling a provider
 * adapter at submit time. Every other service is manual: the request is saved
 * as pending after the wallet debit and waits for staff/admin completion or
 * rejection (with automatic refund).
 */
export const AUTO_SERVICE_IDS = Object.freeze([
  "nin-verification",
  "nin-verification-v2",
  "nin-verification-v3",
  "bvn-verification",
]);

export const isAutoService = (serviceId) =>
  AUTO_SERVICE_IDS.includes(serviceId);

export const getServiceFulfilment = (serviceId) =>
  isAutoService(serviceId) ? "auto" : "manual";
