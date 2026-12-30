import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Construction,
  Loader2,
  Lock,
  RotateCcw,
  Wallet as WalletIcon,
} from "lucide-react";
import PropTypes from "prop-types";

import { useAuth } from "@/contexts/AuthContext";
import { useApi } from "@/contexts/ApiContext";
import ServiceHistoryTable from "@/components/ServiceHistoryTable";
import ConfirmModal from "@/components/ConfirmModal";
import PinResultReveal from "@/components/PinResultReveal";
import { WALLET_UPDATED_EVENT } from "@/components/WalletBalance";
import {
  MAX_PIN_PURCHASE_QUANTITY,
  canAccessService,
  getCategoryById,
  getDisabledReason,
  isNimcService,
  isServiceAvailable,
  isStockService,
  parsePinPurchaseQuantity,
} from "@/config/services";
import { useServiceAvailability } from "@/config/serviceAvailability";
import {
  hasValidationErrors,
  validateServiceInputs,
} from "@/config/serviceValidation";
import { formatNaira } from "@/utils/formatNaira";
import {
  isSensitiveField,
  maskSensitiveValue,
} from "@/utils/mask";

const getInitialValues = (inputs = []) =>
  (inputs || []).reduce((accumulator, field) => {
    accumulator[field.name] = "";
    return accumulator;
  }, {});

const formatInputLabel = (value) =>
  String(value)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/^./, (letter) => letter.toUpperCase());

const optionValue = (option) =>
  typeof option === "string" ? option : option?.value;
const optionLabel = (option) =>
  typeof option === "string" ? option : option?.label ?? option?.value;

const createIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `req-${Date.now()}-${rand}`;
};

const emitWalletUpdated = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(WALLET_UPDATED_EVENT));
  }
};

const extractServerError = (error, fallbackPrice) => {
  const status = error?.status ?? 0;
  const code = error?.code || "";
  const data = error?.data || {};
  const details = error?.details || data?.error?.details || {};

  if (status === 402 || code === "INSUFFICIENT_BALANCE") {
    return {
      kind: "insufficient_balance",
      title: "Insufficient wallet balance",
      message:
        error?.message ||
        "Your wallet balance is too low for this service. Please fund your wallet and try again.",
    };
  }

  if (status === 403) {
    if (code === "NIMC_LICENCE_REQUIRED") {
      return {
        kind: "nimc_licence",
        title: "Requires NIMC licence",
        message:
          error?.message ||
          "Requires NIMC licence. NIMC Services are disabled on this server.",
      };
    }
    if (code === "SERVICE_DISABLED") {
      return {
        kind: "forbidden",
        title: "Service disabled",
        message:
          error?.message || "This service is currently disabled on the server.",
      };
    }
    return {
      kind: "forbidden",
      title: "Access denied",
      message:
        error?.message || "Your role does not have permission to use this service.",
    };
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    return {
      kind: "validation",
      title: "Please check your details",
      message: error?.message || "Please check the submitted details.",
      fields: details?.fields && typeof details.fields === "object" ? details.fields : {},
    };
  }

  if (
    code === "PROVIDER_FAILED" ||
    data?.refunded === true ||
    data?.status === "refunded"
  ) {
    return {
      kind: "refunded",
      title: "Provider failed — wallet refunded",
      message:
        error?.message ||
        "The provider request failed. Your wallet has been automatically refunded.",
      refundReference: data?.refundReference || null,
      requestedAmount:
        data?.requestedAmount !== undefined
          ? Number(data.requestedAmount)
          : fallbackPrice,
      currency: data?.currency || "NGN",
      balance: data?.balance !== undefined ? Number(data.balance) : null,
      requestId: data?.requestId || null,
    };
  }

  if (code === "OUT_OF_STOCK") {
    return {
      kind: "out_of_stock",
      title: "Out of stock",
      message:
        error?.message ||
        "This PIN is currently out of stock. No charge was made to your wallet.",
    };
  }

  if (status === 409 || code === "REQUEST_IN_PROGRESS") {
    return {
      kind: "conflict",
      title: "Request already in progress",
      message:
        error?.message ||
        "A matching request is already being processed. Please wait a moment.",
    };
  }

  if (
    error?.name === "AbortError" ||
    code === "TIMEOUT" ||
    status === 408 ||
    status === 504
  ) {
    return {
      kind: "retryable",
      title: "Request timed out",
      message:
        "The request timed out before we received confirmation. You can safely retry — your wallet will not be charged twice.",
    };
  }

  if (status === 0 || code === "NETWORK_ERROR" || status >= 500) {
    return {
      kind: "retryable",
      title: "Request could not be confirmed",
      message:
        error?.message ||
        "Something went wrong before we received confirmation. You can safely retry — your wallet will not be charged twice.",
    };
  }

  return {
    kind: "generic",
    title: "Request failed",
    message: error?.message || "Something went wrong. Please try again.",
  };
};

const isDefinitiveOutcome = (parsed) =>
  parsed?.kind === "insufficient_balance" ||
  parsed?.kind === "nimc_licence" ||
  parsed?.kind === "forbidden" ||
  parsed?.kind === "validation" ||
  parsed?.kind === "refunded" ||
  parsed?.kind === "out_of_stock";

const ServicePage = ({ service }) => {
  const { currentUser } = useAuth();
  const { get, post, mockMode, apiConfigured } = useApi();
  const availability = useServiceAvailability();

  const inputs = useMemo(() => service?.inputs || [], [service?.inputs]);
  const available = isServiceAvailable(service, availability);
  const allowed = canAccessService(service, currentUser);
  const stockService = isStockService(service?.id);

  const [values, setValues] = useState(() => getInitialValues(inputs));
  const [quantity, setQuantity] = useState("1");
  const [errors, setErrors] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);
  const [walletBalance, setWalletBalance] = useState(null);
  const [serverPrice, setServerPrice] = useState(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  const inFlightRef = useRef(false);
  const idempotencyKeyRef = useRef(null);

  useEffect(() => {
    setValues(getInitialValues(inputs));
    setQuantity("1");
    setErrors({});
    setConfirmOpen(false);
    setSubmitError(null);
    setResult(null);
    setServerPrice(null);
    inFlightRef.current = false;
    idempotencyKeyRef.current = null;
  }, [inputs, service?.id]);

  useEffect(() => {
    if (!available || !allowed || service.placeholder || service.page) {
      return undefined;
    }
    if (!mockMode && !apiConfigured) return undefined;

    let cancelled = false;

    const loadWallet = async () => {
      try {
        const data = await get("/wallet");
        if (!cancelled && data?.balance !== undefined) {
          setWalletBalance(Number(data.balance));
        }
      } catch (error) {
        if (!cancelled) {
          console.error(
            "Failed to load wallet for service page:",
            error?.message || "unknown error",
          );
        }
      }
    };

    const loadServicePrice = async () => {
      try {
        const data = await get("/services");
        if (!cancelled && Array.isArray(data?.services)) {
          const match = data.services.find((entry) => entry.id === service.id);
          if (match && match.price !== undefined) {
            setServerPrice(Number(match.price));
          }
        }
      } catch {
        // Price remains authoritative on the server during submission.
      }
    };

    loadWallet();
    loadServicePrice();

    return () => {
      cancelled = true;
    };
  }, [
    apiConfigured,
    allowed,
    available,
    get,
    mockMode,
    service?.id,
    service?.page,
    service?.placeholder,
  ]);

  if (!service) return null;

  const displayPrice =
    serverPrice !== null ? serverPrice : Number(service.priceMock) || 0;
  const parsedQuantity = stockService
    ? parsePinPurchaseQuantity(quantity)
    : 1;
  const quantityNumber = parsedQuantity || 1;
  const totalPrice = displayPrice * quantityNumber;

  if (isNimcService(service) && !availability.loaded) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h1 className="title">{service.name}</h1>
          <p className="text-sm text-muted">{service.description}</p>
        </div>
        <section
          role="status"
          className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-5 text-sm text-muted sm:p-6"
        >
          <Loader2 className="size-4 animate-spin" />
          Checking service availability...
        </section>
      </div>
    );
  }

  if (!available) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h1 className="title">{service.name}</h1>
          <p className="text-sm text-muted">{service.description}</p>
        </div>
        <section
          role="alert"
          className="rounded-2xl border border-amber-500/30 bg-surface p-5 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-500">
              <Lock size={22} />
            </span>
            <div>
              <p className="font-semibold text-ink">
                {getDisabledReason(service, availability)}
              </p>
              <p className="mt-1 text-sm text-muted">
                This service is disabled in this environment. No request was
                sent and no wallet debit can be made.
              </p>
            </div>
          </div>
        </section>
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
        >
          <ArrowLeft size={16} />
          Back to dashboard
        </Link>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="title">{service.name}</h1>
        <section className="rounded-2xl border border-line bg-surface p-5">
          <p className="font-semibold text-ink">You do not have access</p>
          <p className="mt-1 text-sm text-muted">
            Your role does not have permission to use this service.
          </p>
        </section>
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
        >
          <ArrowLeft size={16} />
          Back to dashboard
        </Link>
      </div>
    );
  }

  if (service.placeholder) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            {getCategoryById(service.category)?.label || "Services"}
          </span>
          <h1 className="title">{service.name}</h1>
          <p className="text-sm text-muted">{service.description}</p>
        </div>
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
              <Construction size={22} />
            </span>
            <div>
              <p className="font-semibold text-ink">Coming soon</p>
              <p className="mt-1 text-sm text-muted">
                This is a placeholder entry. No request is made until the NYSC
                integration is enabled.
              </p>
            </div>
          </div>
        </section>
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
        >
          <ArrowLeft size={16} />
          Back to dashboard
        </Link>
      </div>
    );
  }

  const category = getCategoryById(service.category);
  const Icon = service.icon || category?.icon;

  const handleQuantityChange = (value) => {
    if (quantity !== value) {
      idempotencyKeyRef.current = null;
    }
    setQuantity(value);
    setErrors((previous) => {
      if (!previous.quantity) return previous;
      const next = { ...previous };
      delete next.quantity;
      return next;
    });
  };

  const handleChange = (field, value) => {
    if (values[field.name] !== value) {
      // Editing inputs starts a new logical request, so discard any prior key.
      idempotencyKeyRef.current = null;
    }
    setValues((previous) => ({ ...previous, [field.name]: value }));
    setErrors((previous) => {
      if (!previous[field.name]) return previous;
      const next = { ...previous };
      delete next[field.name];
      return next;
    });
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (submitting || inFlightRef.current) return;
    setSubmitError(null);
    const nextErrors = validateServiceInputs(inputs, values);
    if (stockService && !parsedQuantity) {
      nextErrors.quantity = `Enter a whole number between 1 and ${MAX_PIN_PURCHASE_QUANTITY}.`;
    }
    setErrors(nextErrors);
    if (hasValidationErrors(nextErrors)) return;
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    // Generate once per confirmed attempt and reuse across retries until a
    // definitive outcome occurs or the user edits the form inputs.
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey();
    }
    const idempotencyKey = idempotencyKeyRef.current;

    try {
      const response = await post(
        `/services/${encodeURIComponent(service.id)}`,
        stockService
          ? { inputs: values, quantity: parsedQuantity }
          : { inputs: values },
        { idempotencyKey },
      );

      if (response?.balance !== undefined) {
        setWalletBalance(Number(response.balance));
      }
      emitWalletUpdated();

      if (response?.refunded || response?.status === "refunded") {
        setHistoryRefreshKey((key) => key + 1);
        idempotencyKeyRef.current = null;
        setSubmitError({
          kind: "refunded",
          title: "Provider failed — wallet refunded",
          message:
            response?.error?.message ||
            "The provider request failed. Your wallet has been automatically refunded.",
          refundReference: response?.refundReference || null,
          requestedAmount:
            response?.requestedAmount !== undefined
              ? Number(response.requestedAmount)
              : totalPrice,
          currency: response?.currency || "NGN",
          balance:
            response?.balance !== undefined ? Number(response.balance) : null,
          requestId: response?.requestId || null,
        });
        setConfirmOpen(false);
        return;
      }

      if (response?.success === false) {
        setSubmitError({
          kind: "generic",
          title: "Request failed",
          message:
            response?.error?.message ||
            response?.message ||
            "Service request failed.",
        });
        setConfirmOpen(false);
        return;
      }

      setHistoryRefreshKey((key) => key + 1);
      idempotencyKeyRef.current = null;

      const payload = response?.result || {};
      const resultStatus = response?.status || payload?.status || "";
      const resultQuantity =
        Number(response?.quantity || payload?.quantity) ||
        (Array.isArray(payload?.pins) ? payload.pins.length : 1);
      const stockPinReady =
        stockService &&
        (payload?.type === "pin" ||
          typeof payload?.pin === "string" ||
          (Array.isArray(payload?.pins) && payload.pins.length > 0));
      setResult({
        ...payload,
        requestId: response?.requestId || payload?.requestId || null,
        serviceName: response?.serviceName || service.name,
        amount:
          response?.amount !== undefined
            ? Number(response.amount)
            : totalPrice,
        quantity: stockPinReady ? resultQuantity : payload?.quantity,
        status: stockPinReady
          ? "completed"
          : resultStatus ||
            (String(payload?.status || "").toLowerCase() === "pending"
              ? "pending"
              : "completed"),
        reference: response?.reference || payload?.reference || null,
        maskedInputs: response?.maskedInputs || {},
        message: stockPinReady
          ? resultQuantity > 1
            ? `Your ${resultQuantity} PINs have been delivered. Reveal them below and keep them safe.`
            : "Your PIN has been delivered. Reveal it below and keep it safe."
          : response?.message || payload?.message || null,
        mock: Boolean(payload?.mock),
        idempotentReplay: Boolean(response?.idempotentReplay),
        ...(stockPinReady
          ? {
              title:
                resultQuantity > 1
                  ? "Your PINs are ready"
                  : "Your PIN is ready",
            }
          : {}),
      });

      setValues(getInitialValues(inputs));
      setConfirmOpen(false);
    } catch (error) {
      const parsed = extractServerError(error, totalPrice);
      if (isDefinitiveOutcome(parsed)) {
        idempotencyKeyRef.current = null;
      }
      if (parsed.kind === "validation" && parsed.fields) {
        setErrors((previous) => ({ ...previous, ...parsed.fields }));
      }
      if (parsed.kind === "refunded") {
        setHistoryRefreshKey((key) => key + 1);
        if (parsed.balance !== null && !Number.isNaN(parsed.balance)) {
          setWalletBalance(parsed.balance);
        }
        emitWalletUpdated();
      }
      setSubmitError(parsed);
      setConfirmOpen(false);
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const renderField = (field) => {
    const fieldId = `service-${service.id}-${field.name}`;
    const errorId = `${fieldId}-error`;
    const hasError = Boolean(errors[field.name]);
    const sharedClasses =
      "mt-1.5 h-11 w-full rounded-xl border bg-app px-3 text-sm text-ink placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-60";

    return (
      <div key={field.name}>
        <label
          htmlFor={fieldId}
          className="text-sm font-medium text-ink"
        >
          {field.label}
        </label>

        {field.type === "select" ? (
          <select
            id={fieldId}
            name={field.name}
            value={values[field.name] ?? ""}
            onChange={(event) => handleChange(field, event.target.value)}
            disabled={submitting}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            className={`${sharedClasses} ${hasError ? "border-rose-500" : "border-line"}`}
          >
            <option value="">Select {field.label.toLowerCase()}</option>
            {(field.options || []).map((option) => (
              <option
                key={optionValue(option)}
                value={optionValue(option)}
              >
                {optionLabel(option)}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={fieldId}
            name={field.name}
            type={field.type || "text"}
            value={values[field.name] ?? ""}
            onChange={(event) => handleChange(field, event.target.value)}
            placeholder={field.placeholder}
            inputMode={field.inputMode}
            maxLength={field.maxLength}
            autoComplete={field.autoComplete || "off"}
            disabled={submitting}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            className={`${sharedClasses} ${hasError ? "border-rose-500" : "border-line"}`}
          />
        )}

        {isSensitiveField(field) && (
          <p className="mt-1 text-xs text-muted">
            {service.id.startsWith("nin-verification")
              ? "You're charged only if the verification succeeds."
              : "Masked in confirmations, results and history."}
          </p>
        )}

        {hasError && (
          <p
            id={errorId}
            role="alert"
            className="mt-1 text-xs font-medium text-rose-400"
          >
            {errors[field.name]}
          </p>
        )}
      </div>
    );
  };

  const renderSubmitAlert = () => {
    if (!submitError) return null;

    if (submitError.kind === "refunded") {
      return (
        <div
          role="alert"
          className="mb-5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200"
        >
          <div className="flex items-start gap-3">
            <RotateCcw className="mt-0.5 size-5 flex-shrink-0 text-amber-400" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold text-ink">{submitError.title}</p>
              <p className="text-muted">{submitError.message}</p>
              <dl className="grid gap-2 pt-1 text-xs sm:grid-cols-2">
                {submitError.refundReference && (
                  <div className="rounded-lg border border-line bg-app p-2.5">
                    <dt className="text-muted">Refund reference</dt>
                    <dd className="mt-0.5 break-all font-medium text-ink">
                      {submitError.refundReference}
                    </dd>
                  </div>
                )}
                {submitError.requestedAmount !== null && (
                  <div className="rounded-lg border border-line bg-app p-2.5">
                    <dt className="text-muted">Amount refunded</dt>
                    <dd className="mt-0.5 font-medium text-emerald-400">
                      {formatNaira(submitError.requestedAmount)}
                    </dd>
                  </div>
                )}
                {submitError.balance !== null &&
                  !Number.isNaN(submitError.balance) && (
                    <div className="rounded-lg border border-line bg-app p-2.5">
                      <dt className="text-muted">Updated balance</dt>
                      <dd className="mt-0.5 font-medium text-ink">
                        {formatNaira(submitError.balance)}
                      </dd>
                    </div>
                  )}
              </dl>
            </div>
          </div>
        </div>
      );
    }

    if (submitError.kind === "out_of_stock") {
      return (
        <div
          role="alert"
          className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-5 flex-shrink-0 text-amber-400" />
          <div className="space-y-1">
            <p className="font-semibold text-ink">Out of stock</p>
            <p>{submitError.message}</p>
          </div>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="mb-5 flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400"
      >
        <AlertTriangle className="mt-0.5 size-4 flex-shrink-0" />
        <div className="space-y-1">
          {submitError.title && (
            <p className="font-semibold text-rose-300">{submitError.title}</p>
          )}
          <p>{submitError.message}</p>
          {submitError.kind === "insufficient_balance" && (
            <Link
              to="/wallet"
              className="inline-flex pt-1 text-xs font-semibold text-accent underline-offset-2 hover:underline"
            >
              Go to wallet →
            </Link>
          )}
        </div>
      </div>
    );
  };

  const isPendingResult =
    result !== null &&
    !stockService &&
    String(result.status || "").toLowerCase() === "pending";
  const isStockPinResult =
    result !== null &&
    stockService &&
    (result.type === "pin" ||
      typeof result.pin === "string" ||
      (Array.isArray(result.pins) && result.pins.length > 0));
  const stockResultQuantity =
    Number(result?.quantity || result?.pins?.length) || 1;
  const resultStatusLabel = isPendingResult
    ? "Pending - awaiting staff/admin fulfilment"
    : String(result?.status || "completed")
        .replace(/_/g, " ")
        .replace(/^./, (letter) => letter.toUpperCase());

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
          {category?.label || "Services"}
        </span>
        <div className="flex items-center gap-3">
          {Icon && (
            <span className="grid size-10 flex-shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
              <Icon size={20} />
            </span>
          )}
          <h1 className="title">{service.name}</h1>
        </div>
        <p className="text-sm text-muted">{service.description}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {result ? (
            <section
              aria-labelledby="service-result-heading"
              className={
                isPendingResult
                  ? "rounded-2xl border border-amber-500/30 bg-surface p-5 sm:p-6"
                  : "rounded-2xl border border-emerald-500/30 bg-surface p-5 sm:p-6"
              }
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span
                    className={
                      isPendingResult
                        ? "grid size-11 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-500"
                        : "grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-500"
                    }
                  >
                    {isPendingResult ? (
                      <Clock size={22} />
                    ) : (
                      <CheckCircle2 size={22} />
                    )}
                  </span>
                  <div>
                    <h2
                      id="service-result-heading"
                      className="text-lg font-semibold text-ink"
                    >
                      {result.title ||
                        (isPendingResult
                          ? "Request pending"
                          : `${service.name} result`)}
                    </h2>
                    <p className="mt-1 text-sm text-muted">
                      {result.message ||
                        (isPendingResult
                          ? "Request submitted and awaiting staff/admin fulfilment."
                          : "Request completed.")}
                    </p>
                  </div>
                </div>
                {result.mock && (
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-500">
                    Mock result (demo only)
                  </span>
                )}
              </div>

              <dl className="mt-5 grid gap-2 text-sm sm:grid-cols-2">
                <div className="rounded-xl border border-line bg-app p-3">
                  <dt className="text-xs text-muted">Reference</dt>
                  <dd className="mt-0.5 break-all font-medium text-ink">
                    {result.reference || "—"}
                  </dd>
                </div>
                <div className="rounded-xl border border-line bg-app p-3">
                  <dt className="text-xs text-muted">Status</dt>
                  <dd className="mt-0.5 font-medium capitalize text-ink">
                    {resultStatusLabel}
                  </dd>
                </div>
                <div className="rounded-xl border border-line bg-app p-3">
                  <dt className="text-xs text-muted">Amount charged</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {formatNaira(result.amount)}
                  </dd>
                </div>
                {isStockPinResult && stockResultQuantity > 1 && (
                  <div className="rounded-xl border border-line bg-app p-3">
                    <dt className="text-xs text-muted">Quantity</dt>
                    <dd className="mt-0.5 font-medium text-ink">
                      {stockResultQuantity} PINs
                    </dd>
                  </div>
                )}
                {result.maskedInputs &&
                  Object.keys(result.maskedInputs).length > 0 && (
                    <div className="rounded-xl border border-line bg-app p-3">
                      <dt className="text-xs text-muted">Submitted</dt>
                      <dd className="mt-1 space-y-1">
                        {Object.entries(result.maskedInputs).map(
                          ([name, value]) => {
                            const field = inputs.find(
                              (entry) => entry.name === name,
                            );
                            return (
                              <span
                                key={name}
                                className="flex justify-between gap-3 text-xs"
                              >
                                <span className="text-muted">
                                  {field?.label || formatInputLabel(name)}
                                </span>
                                <span className="break-all font-medium text-ink">
                                  {String(value)}
                                </span>
                              </span>
                            );
                          },
                        )}
                      </dd>
                    </div>
                  )}
              </dl>

              {Array.isArray(result.details) && result.details.length > 0 && (
                <div className="mt-4 rounded-xl border border-line bg-app p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                    Returned details
                  </p>
                  <dl className="mt-2 divide-y divide-line">
                    {result.details.map((detail, index) => (
                      <div
                        key={`${detail.label}-${index}`}
                        className="flex justify-between gap-4 py-2 text-sm"
                      >
                        <dt className="text-muted">{detail.label}</dt>
                        <dd className="break-all text-right font-medium text-ink">
                          {detail.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {isStockPinResult && (
                <div className="mt-4 rounded-xl border border-line bg-app p-4">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                    {stockResultQuantity > 1 ? "Your PINs" : "Your PIN"}
                  </p>
                  <PinResultReveal
                    requestId={result.requestId || result.reference || null}
                    pin={typeof result.pin === "string" ? result.pin : null}
                    serial={
                      typeof result.serial === "string" ? result.serial : null
                    }
                    pins={Array.isArray(result.pins) ? result.pins : null}
                    quantity={stockResultQuantity}
                  />
                </div>
              )}

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setResult(null)}
                  className="inline-flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  Run another request
                </button>
                <Link
                  to="/history"
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-line px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  View history
                </Link>
              </div>
            </section>
          ) : (
            <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
              {renderSubmitAlert()}

              <form
                onSubmit={handleSubmit}
                noValidate
                aria-busy={submitting || undefined}
                className="flex flex-col gap-4"
              >
                {inputs.map(renderField)}

                {stockService && (
                  <div>
                    <label
                      htmlFor={`service-${service.id}-quantity`}
                      className="text-sm font-medium text-ink"
                    >
                      Quantity
                    </label>
                    <input
                      id={`service-${service.id}-quantity`}
                      name="quantity"
                      type="number"
                      min="1"
                      max={MAX_PIN_PURCHASE_QUANTITY}
                      step="1"
                      value={quantity}
                      onChange={(event) =>
                        handleQuantityChange(event.target.value)
                      }
                      disabled={submitting}
                      aria-invalid={Boolean(errors.quantity) || undefined}
                      aria-describedby={
                        errors.quantity
                          ? `service-${service.id}-quantity-error`
                          : `service-${service.id}-quantity-help`
                      }
                      className={`mt-1.5 h-11 w-full rounded-xl border bg-app px-3 text-sm text-ink placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-60 ${
                        errors.quantity ? "border-rose-500" : "border-line"
                      }`}
                    />
                    <p
                      id={`service-${service.id}-quantity-help`}
                      className="mt-1 text-xs text-muted"
                    >
                      Buy up to {MAX_PIN_PURCHASE_QUANTITY} PINs in one payment.
                    </p>
                    {errors.quantity && (
                      <p
                        id={`service-${service.id}-quantity-error`}
                        role="alert"
                        className="mt-1 text-xs font-medium text-rose-400"
                      >
                        {errors.quantity}
                      </p>
                    )}
                  </div>
                )}

                {stockService && (
                  <p className="text-sm text-muted">
                    Your PIN appears below after payment
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting && <Loader2 className="size-4 animate-spin" />}
                  {stockService
                    ? quantityNumber > 1
                      ? "Buy PINs"
                      : "Buy PIN"
                    : "Continue to payment"}
                </button>
              </form>
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center gap-2 text-muted">
              <WalletIcon size={16} />
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em]">
                Wallet &amp; price
              </p>
            </div>
            <p className="mt-3 text-xs text-muted">Service price</p>
            <p className="text-2xl font-bold text-ink">
              {formatNaira(displayPrice)}
            </p>
            {stockService && quantityNumber > 1 && (
              <p className="mt-1 text-xs text-muted">
                Total for {quantityNumber} PINs:{" "}
                <span className="font-semibold text-ink">
                  {formatNaira(totalPrice)}
                </span>
              </p>
            )}
            <div className="mt-4 border-t border-line pt-3">
              <p className="text-xs text-muted">Wallet balance</p>
              <p className="text-sm font-semibold text-ink">
                {walletBalance === null
                  ? "Loading..."
                  : formatNaira(walletBalance)}
              </p>
            </div>
            {mockMode && (
              <p className="mt-3 text-xs text-muted">
                Mock mode is on. Results are clearly fake demo data.
              </p>
            )}
          </div>

          <Link
            to="/"
            className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
          >
            <ArrowLeft size={16} />
            Back to dashboard
          </Link>
        </aside>
      </div>

      <ServiceHistoryTable
        serviceId={service.id}
        refreshKey={historyRefreshKey}
      />

      <ConfirmModal
        open={confirmOpen}
        title={`Confirm ${service.name}`}
        tone="primary"
        confirmLabel="Pay & continue"
        loadingLabel="Processing..."
        loading={submitting}
        onCancel={() => {
          if (!submitting) setConfirmOpen(false);
        }}
        onConfirm={handleConfirm}
        message={
          <div className="space-y-3">
            <p>
              Confirm the details below before submitting to the server.
            </p>
            <div className="space-y-1 rounded-xl border border-line bg-surface-2 p-3 text-sm">
              <div className="flex justify-between gap-4">
                <span>Service</span>
                <span className="text-right font-medium text-ink">
                  {service.name}
                </span>
              </div>
              {stockService && (
                <>
                  <div className="flex justify-between gap-4">
                    <span>Quantity</span>
                    <span className="font-medium text-ink">
                      {quantityNumber} {quantityNumber === 1 ? "PIN" : "PINs"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span>Price per PIN</span>
                    <span className="text-ink">
                      {formatNaira(displayPrice)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between gap-4">
                <span>{stockService ? "Total" : "Price"}</span>
                <span className="font-semibold text-ink">
                  {formatNaira(stockService ? totalPrice : displayPrice)}
                </span>
              </div>
              {walletBalance !== null && (
                <div className="flex justify-between gap-4">
                  <span>Wallet balance</span>
                  <span className="text-ink">{formatNaira(walletBalance)}</span>
                </div>
              )}
            </div>
            {inputs.some((field) => values[field.name]) && (
              <dl className="space-y-1 text-xs">
                {inputs
                  .filter((field) => values[field.name])
                  .map((field) => (
                    <div
                      key={field.name}
                      className="flex justify-between gap-4"
                    >
                      <dt>{field.label}</dt>
                      <dd className="break-all text-right font-medium text-ink">
                        {isSensitiveField(field)
                          ? maskSensitiveValue(field, values[field.name])
                          : values[field.name]}
                      </dd>
                    </div>
                  ))}
              </dl>
            )}
            <p className="text-xs text-muted">
              Sensitive values are masked in confirmations, results and
              history.
            </p>
          </div>
        }
      />
    </div>
  );
};

ServicePage.propTypes = {
  service: PropTypes.shape({
    id: PropTypes.string.isRequired,
    category: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    description: PropTypes.string,
    icon: PropTypes.elementType,
    priceMock: PropTypes.number,
    inputs: PropTypes.arrayOf(
      PropTypes.shape({
        name: PropTypes.string.isRequired,
        label: PropTypes.string.isRequired,
        type: PropTypes.string,
        options: PropTypes.array,
        sensitive: PropTypes.bool,
      }),
    ),
    providerKey: PropTypes.string,
    placeholder: PropTypes.bool,
    page: PropTypes.string,
  }).isRequired,
};

export default ServicePage;
