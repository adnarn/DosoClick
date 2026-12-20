/**
 * Format an amount as Nigerian Naira using the platform-wide Intl settings.
 * Pass options to override fraction digits (for example balance displays that
 * want two decimals).
 */
export const formatNaira = (amount, options = {}) => {
  const numeric = Number(amount)
  const value = Number.isFinite(numeric) ? numeric : 0

  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    ...options,
  }).format(value)
}

export default formatNaira
