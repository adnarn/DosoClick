import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Wallet as WalletIcon,
} from "lucide-react";
import PropTypes from "prop-types";

import { useApi } from "@/contexts/ApiContext";
import {
  getCategoryById,
  getServiceAvailabilityEntry,
} from "@/config/services";
import {
  loadServiceAvailability,
  useServiceAvailability,
} from "@/config/serviceAvailability";
import ConfirmModal from "@/components/ConfirmModal";
import { WALLET_UPDATED_EVENT } from "@/components/WalletBalance";
import { buildCsv } from "@/utils/csvExport";
import { formatNaira } from "@/utils/formatNaira";

const DEFAULT_PATTERN = "^[A-Za-z0-9]{6,30}$";
const PAGE_SIZE = 10;

const FILTER_STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "processing", label: "Processing (includes pending)" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed / rejected" },
];

const SORT_OPTIONS = [
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
  { value: "updatedAt:desc", label: "Recently updated" },
  { value: "status:asc", label: "Status" },
  { value: "amount:desc", label: "Amount (high to low)" },
];

const STATUS_BADGE = {
  pending: "bg-amber-500/10 text-amber-500",
  processing: "bg-sky-500/10 text-sky-500",
  completed: "bg-emerald-500/10 text-emerald-500",
  rejected: "bg-rose-500/10 text-rose-400",
  refunded: "bg-rose-500/10 text-rose-400",
  failed: "bg-rose-500/10 text-rose-400",
};

const STATUS_LABEL = {
  pending: "Pending",
  processing: "Processing",
  completed: "Completed",
  rejected: "Rejected",
  refunded: "Refunded",
  failed: "Failed",
};

const EMPTY_STATS = Object.freeze({
  total: 0,
  pending: 0,
  inProgress: 0,
  processing: 0,
  completed: 0,
  failed: 0,
});

const createIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `bulk-${Date.now()}-${rand}`;
};

const emitWalletUpdated = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(WALLET_UPDATED_EVENT));
  }
};

const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");

export const parseTrackingIds = (text, pattern) => {
  const tokens = String(text || "")
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  const uniqueIds = Array.from(new Set(tokens));
  let regex;
  try {
    regex = pattern instanceof RegExp ? pattern : new RegExp(pattern || DEFAULT_PATTERN);
  } catch {
    regex = new RegExp(DEFAULT_PATTERN);
  }
  const invalidIds = uniqueIds.filter((id) => {
    const match = regex.exec(id);
    return !match || match[0] !== id;
  });
  return {
    tokens,
    uniqueIds,
    invalidIds,
    duplicatesRemoved: tokens.length - uniqueIds.length,
  };
};

export const maskTrackingIdPreview = (value) => {
  const text = String(value || "");
  if (text.length <= 4) return "*".repeat(text.length);
  return `${text.slice(0, 2)}${"*".repeat(Math.max(3, text.length - 4))}${text.slice(-2)}`;
};

/**
 * Build CSV rows using only masked identifiers and masked result fields.
 * Raw tracking IDs, NINs and names never reach this function.
 */
export const buildBulkJobCsvRows = (jobs = []) =>
  (jobs || []).map((job) => {
    const status = String(job.status || "");
    return {
      reference: job.reference || "",
      service: job.serviceName || "",
      trackingId: job.trackingIdMasked || job.maskedTrackingId || "",
      status: STATUS_LABEL[status] || status,
      amount: Number(job.amount) || 0,
      currency: job.currency || "NGN",
      name: job.result?.name || "",
      nin: job.result?.nin || "",
      message:
        job.rejectionReason || job.result?.message || job.message || "",
      slipAvailable: job.slipAvailable ? "Yes" : "No",
      createdAt: job.createdAt || "",
      updatedAt: job.updatedAt || "",
    };
  });

export const buildBulkJobsCsv = (jobs, serviceName) =>
  buildCsv(
    buildBulkJobCsvRows(jobs).map((row) => ({
      ...row,
      ...(serviceName ? { service: serviceName } : {}),
    })),
  );

const downloadCsvFile = (csv, filename) => {
  if (!csv || typeof document === "undefined") return false;
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return false;
  }
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  const revokeObjectURL = URL.revokeObjectURL;
  if (typeof revokeObjectURL === "function") {
    setTimeout(() => revokeObjectURL.call(URL, url), 0);
  }
  return true;
};

const resolveServerUrl = (apiBaseUrl, url) => {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  const base = String(apiBaseUrl || "").replace(/\/+$/, "");
  if (!base) return url;
  const withoutApi = base.endsWith("/api") ? base.slice(0, -4) : base;
  return `${withoutApi}${url}`;
};

const extractError = (error, fallback) => ({
  status: error?.status ?? 0,
  code: error?.code || "",
  message: error?.message || fallback,
});

const BulkJobPage = ({ service }) => {
  const { get, post, mockMode, apiConfigured, apiBaseUrl } = useApi();
  const availability = useServiceAvailability();

  const entry = getServiceAvailabilityEntry(service, availability);
  const bulkConfig = useMemo(
    () => ({
      maxIdsPerSubmission: 100,
      trackingIdPattern: DEFAULT_PATTERN,
      slipFee: 0,
      ...(service?.bulk || {}),
      ...(entry?.bulk || {}),
    }),
    [entry, service],
  );
  const unitPrice = Number(
    entry?.price ?? service?.costPrice ?? service?.priceMock ?? 0,
  );
  const maxIds = Math.max(1, Number(bulkConfig.maxIdsPerSubmission) || 100);
  const pattern = bulkConfig.trackingIdPattern || DEFAULT_PATTERN;

  const availabilityPending = !availability.loaded;
  const locked = availability.loaded && (!entry || !entry.enabled);
  const bulkDisabled =
    availability.loaded && Boolean(entry?.enabled) && entry?.bulk?.enabled === false;
  const canUse = availability.loaded && Boolean(entry?.enabled) && !bulkDisabled;

  const [walletBalance, setWalletBalance] = useState(null);
  const [walletError, setWalletError] = useState("");
  const [jobs, setJobs] = useState([]);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [listLoading, setListLoading] = useState(true);
  const [listRefreshing, setListRefreshing] = useState(false);
  const [listError, setListError] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sort, setSort] = useState("createdAt:desc");
  const [page, setPage] = useState(1);

  const [trackingText, setTrackingText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [submitSuccess, setSubmitSuccess] = useState(null);

  const [checkInput, setCheckInput] = useState("");
  const [checkLoading, setCheckLoading] = useState(false);
  const [checkResult, setCheckResult] = useState(null);
  const [checkError, setCheckError] = useState("");

  const [slipJob, setSlipJob] = useState(null);
  const [slipLoadingId, setSlipLoadingId] = useState(null);
  const [slipError, setSlipError] = useState("");
  const [exportNotice, setExportNotice] = useState("");

  const inFlightRef = useRef(false);
  const idempotencyKeyRef = useRef(null);

  const parsed = useMemo(
    () => parseTrackingIds(trackingText, pattern),
    [pattern, trackingText],
  );
  const total = parsed.uniqueIds.length * unitPrice;
  const insufficient =
    walletBalance !== null &&
    parsed.uniqueIds.length > 0 &&
    total > Number(walletBalance);
  const [sortField, sortOrder] = sort.split(":");

  useEffect(() => {
    loadServiceAvailability(get);
  }, [get]);

  const loadWallet = useCallback(async () => {
    if (!canUse) return;
    if (!mockMode && !apiConfigured) return;
    try {
      const data = await get("/wallet");
      if (data?.balance !== undefined) {
        setWalletBalance(Number(data.balance));
      }
      setWalletError("");
    } catch (error) {
      setWalletError(error?.message || "Unable to load wallet balance.");
    }
  }, [apiConfigured, canUse, get, mockMode]);

  useEffect(() => {
    if (!canUse) return undefined;
    loadWallet();
    const handleWalletUpdated = () => {
      loadWallet();
    };
    window.addEventListener(WALLET_UPDATED_EVENT, handleWalletUpdated);
    return () => {
      window.removeEventListener(WALLET_UPDATED_EVENT, handleWalletUpdated);
    };
  }, [canUse, loadWallet]);

  const loadJobs = useCallback(
    async ({ silent = false } = {}) => {
      if (!canUse) return;
      if (!mockMode && !apiConfigured) {
        setListError("API is not configured. Set VITE_API_URL in client/.env.");
        setListLoading(false);
        setListRefreshing(false);
        return;
      }
      if (silent) setListRefreshing(true);
      else setListLoading(true);
      setListError("");
      try {
        const params = new URLSearchParams({
          serviceId: service.id,
          page: String(page),
          limit: String(PAGE_SIZE),
          sort: sortField || "createdAt",
          order: sortOrder || "desc",
        });
        if (statusFilter) params.set("status", statusFilter);
        if (search.trim()) params.set("search", search.trim());
        const data = await get(`/bulk-jobs?${params.toString()}`);
        const items = Array.isArray(data?.jobs) ? data.jobs : [];
        setJobs(items);
        setStats({ ...EMPTY_STATS, ...(data?.stats || {}) });
        setPagination(
          data?.pagination || {
            page,
            limit: PAGE_SIZE,
            total: items.length,
            totalPages: items.length ? 1 : 0,
          },
        );
      } catch (error) {
        setListError(error?.message || "Failed to load bulk jobs.");
      } finally {
        setListLoading(false);
        setListRefreshing(false);
      }
    },
    [
      apiConfigured,
      canUse,
      get,
      mockMode,
      page,
      search,
      service.id,
      sortField,
      sortOrder,
      statusFilter,
    ],
  );

  useEffect(() => {
    if (!canUse) return;
    loadJobs();
  }, [canUse, loadJobs]);

  const handleTrackingChange = (event) => {
    setTrackingText(event.target.value);
    idempotencyKeyRef.current = null;
    setSubmitError(null);
    setSubmitSuccess(null);
  };

  const handleOpenConfirm = (event) => {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);
    if (submitting || inFlightRef.current) return;
    if (parsed.uniqueIds.length === 0) {
      setSubmitError({
        title: "No tracking IDs yet",
        message: "Paste at least one tracking ID to continue.",
      });
      return;
    }
    if (parsed.invalidIds.length > 0) {
      setSubmitError({
        title: "Invalid tracking ID format",
        message: `${parsed.invalidIds.length} tracking ID${
          parsed.invalidIds.length === 1 ? " is" : "s are"
        } not valid. Use letters and numbers only (${maxIds} IDs max per submission). Example: ${parsed.invalidIds
          .slice(0, 3)
          .join(", ")}.`,
      });
      return;
    }
    if (parsed.uniqueIds.length > maxIds) {
      setSubmitError({
        title: "Too many tracking IDs",
        message: `You can submit up to ${maxIds} unique tracking IDs at a time. Remove ${
          parsed.uniqueIds.length - maxIds
        } to continue.`,
      });
      return;
    }
    if (walletBalance !== null && total > Number(walletBalance)) {
      setSubmitError({
        title: "Insufficient wallet balance",
        message: `This batch costs ${formatNaira(
          total,
        )} but your wallet has ${formatNaira(
          walletBalance,
        )}. No request is sent and nothing is deducted until your balance covers every ID.`,
        kind: "insufficient_balance",
      });
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (inFlightRef.current) return;
    if (parsed.invalidIds.length > 0 || parsed.uniqueIds.length === 0) {
      setConfirmOpen(false);
      return;
    }
    inFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey();
    }
    const idempotencyKey = idempotencyKeyRef.current;
    try {
      const response = await post(
        "/bulk-jobs",
        { serviceId: service.id, trackingIds: parsed.uniqueIds },
        { idempotencyKey },
      );
      if (response?.balance !== undefined) {
        setWalletBalance(Number(response.balance));
      }
      emitWalletUpdated();
      idempotencyKeyRef.current = null;
      setTrackingText("");
      setConfirmOpen(false);
      setSubmitSuccess({
        count: Number(response?.count ?? parsed.uniqueIds.length),
        total: Number(response?.total ?? total),
        idempotentReplay: Boolean(response?.idempotentReplay),
      });
      setPage(1);
      await loadJobs({ silent: true });
    } catch (error) {
      const info = extractError(error, "Bulk submission failed.");
      if (
        info.status === 402 ||
        info.code === "INSUFFICIENT_BALANCE" ||
        info.status === 422 ||
        info.status === 403 ||
        info.code === "NIMC_LICENCE_REQUIRED" ||
        info.code === "SERVICE_DISABLED"
      ) {
        idempotencyKeyRef.current = null;
      }
      setSubmitError({
        title:
          info.status === 402 || info.code === "INSUFFICIENT_BALANCE"
            ? "Insufficient wallet balance"
            : info.code === "NIMC_LICENCE_REQUIRED"
              ? "Requires NIMC licence"
              : "Bulk submission failed",
        message: info.message,
        kind:
          info.status === 402 || info.code === "INSUFFICIENT_BALANCE"
            ? "insufficient_balance"
            : "generic",
      });
      setConfirmOpen(false);
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCheckStatus = async (event) => {
    event.preventDefault();
    const trackingId = checkInput.trim();
    setCheckResult(null);
    setCheckError("");
    if (!trackingId) {
      setCheckError("Enter a tracking ID.");
      return;
    }
    setCheckLoading(true);
    try {
      const response = await post(
        "/bulk-jobs/check-status",
        { serviceId: service.id, trackingId },
        { auth: true },
      );
      if (response?.job) {
        setCheckResult(response.job);
      } else {
        setCheckError("No job was found for that tracking ID.");
      }
    } catch (error) {
      setCheckError(
        error?.status === 404
          ? "No job was found for that tracking ID."
          : error?.message || "Unable to check tracking ID.",
      );
    } finally {
      setCheckLoading(false);
    }
  };

  const triggerDownload = (downloadUrl) => {
    const target = resolveServerUrl(apiBaseUrl, downloadUrl);
    if (!target) return;
    if (typeof window !== "undefined" && typeof window.open === "function") {
      window.open(target, "_blank", "noopener,noreferrer");
    }
  };

  const handleDownloadSlip = async (job, { confirmed = false } = {}) => {
    if (!job?.id) return;
    const fee = Number(job.slipFee) || 0;
    const charged = Boolean(job.slipFeeCharged);
    if (!confirmed && fee > 0 && !charged) {
      setSlipError("");
      setSlipJob(job);
      return;
    }
    setSlipLoadingId(job.id);
    setSlipError("");
    try {
      const response = await post(
        `/bulk-jobs/${job.id}/slip-access`,
        {},
        { auth: true },
      );
      if (response?.balance !== undefined) {
        setWalletBalance(Number(response.balance));
        emitWalletUpdated();
      }
      setSlipJob(null);
      if (response?.downloadUrl) {
        triggerDownload(response.downloadUrl);
      } else {
        setSlipError("The slip download link is missing.");
      }
      loadJobs({ silent: true });
    } catch (error) {
      setSlipJob(null);
      if (error?.status === 402 || error?.code === "INSUFFICIENT_BALANCE") {
        setSlipError(
          `Insufficient wallet balance to pay the ${formatNaira(
            fee,
          )} slip fee. Fund your wallet and try again.`,
        );
      } else {
        setSlipError(error?.message || "Unable to download the slip.");
      }
    } finally {
      setSlipLoadingId(null);
    }
  };

  const handleSearch = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchText.trim());
  };

  const handleExportCsv = () => {
    if (jobs.length === 0) {
      setExportNotice("No jobs to export.");
      return;
    }
    const csv = buildBulkJobsCsv(jobs, service.name);
    const filename = `${service.id || "bulk-jobs"}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    const started = downloadCsvFile(csv, filename);
    setExportNotice(
      started
        ? `Exported ${jobs.length} masked job${jobs.length === 1 ? "" : "s"} to CSV.`
        : "CSV export is not available in this browser.",
    );
  };

  const renderSlipButton = (job, { compact = false } = {}) => {
    if (job.status !== "completed") return null;
    if (job.slipAvailable === false || job.hasSlip === false) return null;
    const fee = Number(job.slipFee) || 0;
    const charged = Boolean(job.slipFeeCharged);
    const loading = slipLoadingId === job.id;
    const label =
      fee > 0 && !charged
        ? `Download slip (${formatNaira(fee)})`
        : "Download slip";
    return (
      <div className="flex flex-col items-start gap-1">
        <button
          type="button"
          onClick={() => handleDownloadSlip(job)}
          disabled={loading}
          className={[
            "inline-flex items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 font-semibold text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-60",
            compact ? "min-h-8 px-2.5 text-xs" : "min-h-9 px-3 text-xs",
          ].join(" ")}
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Download className="size-3.5" />
          )}
          {loading ? "Preparing..." : label}
        </button>
        {fee > 0 && charged && (
          <span className="text-[11px] text-muted">
            Slip fee {formatNaira(fee)} paid
          </span>
        )}
        {fee > 0 && !charged && (
          <span className="text-[11px] text-muted">
            One-time fee per job
          </span>
        )}
      </div>
    );
  };

  const header = (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
        {getCategoryById(service.category)?.label || "Services"}
      </span>
      <div className="flex items-center gap-3">
        {service.icon && (
          <span className="grid size-10 flex-shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
            {(() => {
              const Icon = service.icon;
              return <Icon size={20} />;
            })()}
          </span>
        )}
        <h1 className="title">{service.name}</h1>
      </div>
      <p className="text-sm text-muted">{service.description}</p>
    </div>
  );

  if (availabilityPending) {
    return (
      <div className="flex flex-col gap-5">
        {header}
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

  if (locked || bulkDisabled) {
    const reason = locked
      ? entry?.disabledReason || "Requires NIMC licence"
      : "Bulk tracking-ID requests are not available for this service.";
    return (
      <div className="flex flex-col gap-5">
        {header}
        <section
          role="alert"
          className="rounded-2xl border border-amber-500/30 bg-surface p-5 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-500">
              <Lock size={22} />
            </span>
            <div>
              <p className="font-semibold text-ink">{reason}</p>
              <p className="mt-1 text-sm text-muted">
                This service is locked on the server. No request was sent and no
                wallet debit can be made.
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

  const totalPages = Math.max(1, Number(pagination.totalPages) || 1);

  return (
    <div className="flex flex-col gap-6">
      {header}

      <section aria-label="Bulk job summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs font-medium text-muted">Total</div>
          <div className="mt-1 text-2xl font-bold text-ink">{stats.total}</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs font-medium text-muted">Processing</div>
          <div className="mt-1 text-2xl font-bold text-sky-400">
            {stats.processing}
          </div>
          <div className="mt-0.5 text-[11px] text-muted">Includes pending</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs font-medium text-muted">Completed</div>
          <div className="mt-1 text-2xl font-bold text-emerald-400">
            {stats.completed}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs font-medium text-muted">Failed</div>
          <div className="mt-1 text-2xl font-bold text-rose-400">{stats.failed}</div>
        </div>
      </section>

      <section
        aria-labelledby="bulk-check-heading"
        className="rounded-2xl border border-line bg-surface p-5"
      >
        <div className="flex items-center gap-2">
          <Search className="size-4 text-accent" />
          <h2 id="bulk-check-heading" className="font-semibold text-ink">
            Check a tracking ID
          </h2>
        </div>
        <p className="mt-1 text-sm text-muted">
          Check the status of one of your tracking IDs. Only your own jobs can be
          found.
        </p>
        <form onSubmit={handleCheckStatus} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="bulk-check-input" className="sr-only">
            Check tracking ID
          </label>
          <input
            id="bulk-check-input"
            type="text"
            value={checkInput}
            onChange={(event) => setCheckInput(event.target.value)}
            placeholder="Enter one tracking ID"
            autoComplete="off"
            maxLength={200}
            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-app px-3 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
          <button
            type="submit"
            disabled={checkLoading}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent/90 disabled:opacity-60"
          >
            {checkLoading && <Loader2 className="size-4 animate-spin" />}
            Check status
          </button>
        </form>
        {checkError && (
          <p role="alert" className="mt-3 text-sm text-rose-400">
            {checkError}
          </p>
        )}
        {checkResult && (
          <div
            aria-label="Tracking ID status result"
            className="mt-4 rounded-xl border border-line bg-app p-4 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-ink">
                {checkResult.trackingIdMasked ||
                  checkResult.maskedTrackingId ||
                  "[REDACTED]"}
              </span>
              <span
                className={[
                  "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  STATUS_BADGE[checkResult.status] || "bg-surface-2 text-muted",
                ].join(" ")}
              >
                {STATUS_LABEL[checkResult.status] || checkResult.status}
              </span>
            </div>
            <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted">Reference</dt>
                <dd className="font-medium text-ink">
                  {checkResult.reference || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Amount</dt>
                <dd className="font-medium text-ink">
                  {formatNaira(checkResult.amount)}
                </dd>
              </div>
              {(checkResult.rejectionReason || checkResult.message) && (
                <div className="sm:col-span-2">
                  <dt className="text-muted">Message</dt>
                  <dd className="text-ink">
                    {checkResult.rejectionReason || checkResult.message}
                  </dd>
                </div>
              )}
              {checkResult.result?.name && (
                <div>
                  <dt className="text-muted">Name</dt>
                  <dd className="text-ink">{checkResult.result.name}</dd>
                </div>
              )}
              {checkResult.result?.nin && (
                <div>
                  <dt className="text-muted">NIN</dt>
                  <dd className="text-ink">{checkResult.result.nin}</dd>
                </div>
              )}
            </dl>
            {renderSlipButton(checkResult, { compact: true }) && (
              <div className="mt-3">{renderSlipButton(checkResult, { compact: true })}</div>
            )}
          </div>
        )}
      </section>

      <section
        aria-labelledby="bulk-paste-heading"
        className="rounded-2xl border border-line bg-surface p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="bulk-paste-heading" className="font-semibold text-ink">
              Submit tracking IDs
            </h2>
            <p className="mt-1 text-sm text-muted">
              Paste many tracking IDs at once. We create one request and charge
              one fee per unique ID.
            </p>
          </div>
          <div className="rounded-xl border border-line bg-app px-3 py-2 text-right">
            <div className="flex items-center justify-end gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
              <WalletIcon size={13} />
              Wallet balance
            </div>
            <div className="mt-0.5 text-sm font-semibold text-ink">
              {walletBalance === null ? "Loading..." : formatNaira(walletBalance)}
            </div>
            <Link to="/wallet" className="text-[11px] font-medium text-accent hover:underline">
              Fund wallet
            </Link>
          </div>
        </div>
        {walletError && (
          <p role="alert" className="mt-2 text-xs text-rose-400">
            {walletError}
          </p>
        )}

        <form onSubmit={handleOpenConfirm} className="mt-4 flex flex-col gap-3" noValidate>
          <label htmlFor="bulk-tracking-ids" className="text-sm font-medium text-ink">
            Tracking IDs
          </label>
          <textarea
            id="bulk-tracking-ids"
            value={trackingText}
            onChange={handleTrackingChange}
            placeholder="Paste tracking IDs separated by commas, spaces, tabs, or new lines"
            rows={5}
            autoComplete="off"
            spellCheck={false}
            disabled={submitting}
            className="min-h-28 w-full rounded-xl border border-line bg-app p-3 font-mono text-sm text-ink placeholder:font-sans placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-60"
          />
          <p className="text-xs text-muted">
            Separated by commas, spaces, tabs, or new lines. Duplicates are
            removed automatically. Letters and numbers only; up to {maxIds} IDs
            per submission.
          </p>

          <div
            aria-label="Submission summary"
            className="grid gap-2 rounded-xl border border-line bg-app p-3 text-sm sm:grid-cols-3"
          >
            <div>
              <div className="text-xs text-muted">Unique IDs</div>
              <div className="font-semibold text-ink">{parsed.uniqueIds.length}</div>
            </div>
            <div>
              <div className="text-xs text-muted">Price per ID</div>
              <div className="font-semibold text-ink">{formatNaira(unitPrice)}</div>
            </div>
            <div>
              <div className="text-xs text-muted">Total to pay</div>
              <div className="text-base font-bold text-accent">{formatNaira(total)}</div>
            </div>
            {(parsed.duplicatesRemoved > 0 || parsed.invalidIds.length > 0) && (
              <div className="sm:col-span-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {parsed.duplicatesRemoved > 0 && (
                  <span className="text-muted">
                    Duplicates removed: {parsed.duplicatesRemoved}
                  </span>
                )}
                {parsed.invalidIds.length > 0 && (
                  <span className="font-medium text-rose-400">
                    Invalid format: {parsed.invalidIds.length}
                  </span>
                )}
              </div>
            )}
          </div>

          {insufficient && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
              <AlertTriangle className="mt-0.5 size-4 flex-shrink-0" />
              <span>
                Your wallet balance ({formatNaira(walletBalance)}) is lower than
                this batch total ({formatNaira(total)}). Nothing is deducted if
                the balance cannot cover every ID.
              </span>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300"
            >
              <AlertTriangle className="mt-0.5 size-4 flex-shrink-0" />
              <div className="space-y-1">
                <p className="font-semibold text-rose-200">{submitError.title}</p>
                <p>{submitError.message}</p>
                {submitError.kind === "insufficient_balance" && (
                  <Link
                    to="/wallet"
                    className="inline-flex text-xs font-semibold text-accent hover:underline"
                  >
                    Go to wallet →
                  </Link>
                )}
              </div>
            </div>
          )}

          {submitSuccess && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300"
            >
              <CheckCircle2 className="mt-0.5 size-4 flex-shrink-0" />
              <span>
                Submitted {submitSuccess.count} tracking ID
                {submitSuccess.count === 1 ? "" : "s"} for{" "}
                {formatNaira(submitSuccess.total)}. Each unique ID is now a
                separate job below.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              Continue to confirm
            </button>
            {trackingText.trim() && (
              <button
                type="button"
                onClick={() => {
                  setTrackingText("");
                  idempotencyKeyRef.current = null;
                  setSubmitError(null);
                }}
                disabled={submitting}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
              >
                Clear
              </button>
            )}
          </div>
        </form>
      </section>

      <section aria-labelledby="bulk-jobs-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="bulk-jobs-heading" className="text-lg font-semibold text-ink">
              Your jobs
            </h2>
            <p className="text-sm text-muted">
              Only jobs submitted from your account are shown. Tracking IDs are
              always masked.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadJobs({ silent: true })}
              disabled={listLoading || listRefreshing}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
            >
              <RefreshCw className={`size-4 ${listRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={jobs.length === 0}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Download className="size-4" />
              Export CSV
            </button>
          </div>
        </div>

        <div
          aria-label="Bulk job filters"
          className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <form onSubmit={handleSearch} className="flex flex-col gap-1 sm:col-span-2 lg:col-span-2">
            <label
              htmlFor="bulk-job-search"
              className="text-xs font-medium text-muted"
            >
              Search tracking ID or reference
            </label>
            <div className="flex gap-2">
              <input
                id="bulk-job-search"
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Exact tracking ID or reference"
                className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-app px-3 text-sm text-ink"
              />
              <button
                type="submit"
                aria-label="Search jobs"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line px-3 text-sm font-medium text-ink hover:bg-surface-2"
              >
                <Search className="size-4" />
                Search
              </button>
            </div>
          </form>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            Status
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
              className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
            >
              {FILTER_STATUS_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            Sort
            <select
              aria-label="Sort jobs"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value);
                setPage(1);
              }}
              className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {listError && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
          >
            <span>{listError}</span>
            <button
              type="button"
              onClick={() => loadJobs()}
              className="font-semibold underline"
            >
              Retry
            </button>
          </div>
        )}

        {slipError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
          >
            <AlertTriangle className="mt-0.5 size-4 flex-shrink-0" />
            <span>
              {slipError}
              {(slipError.includes("Insufficient") || slipError.includes("wallet")) && (
                <Link to="/wallet" className="ml-2 font-semibold text-accent hover:underline">
                  Go to wallet →
                </Link>
              )}
            </span>
          </div>
        )}

        {exportNotice && (
          <p role="status" className="text-xs text-muted">
            {exportNotice}
          </p>
        )}

        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-surface-2">
              <tr>
                {[
                  "Tracking ID",
                  "Reference",
                  "Status",
                  "Amount",
                  "Submitted",
                  "Details / slip",
                ].map((heading) => (
                  <th
                    key={heading}
                    className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {listLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted">
                    <span role="status" className="inline-flex items-center gap-2">
                      <Loader2 className="size-4 animate-spin" />
                      Loading jobs...
                    </span>
                  </td>
                </tr>
              ) : jobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted">
                    {search || statusFilter
                      ? "No jobs match your filters."
                      : "No bulk jobs yet. Paste tracking IDs above to submit your first batch."}
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id} className="align-top transition-colors hover:bg-surface-2/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-ink">
                        <FileText className="size-3.5 flex-shrink-0 text-muted" />
                        {job.trackingIdMasked ||
                          job.maskedTrackingId ||
                          job.maskedInputs?.trackingId ||
                          "[REDACTED]"}
                      </div>
                      {job.result?.name && (
                        <div className="mt-1 text-xs text-muted">
                          Name: {job.result.name}
                        </div>
                      )}
                      {job.result?.nin && (
                        <div className="mt-0.5 text-xs text-muted">
                          NIN: {job.result.nin}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-muted">
                      {job.reference || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={[
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          STATUS_BADGE[job.status] || "bg-surface-2 text-muted",
                        ].join(" ")}
                      >
                        {job.status === "pending" && <Clock className="size-3" />}
                        {STATUS_LABEL[job.status] || job.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink">{formatNaira(job.amount)}</td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {formatDate(job.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-2">
                        {(job.rejectionReason ||
                          job.result?.message ||
                          job.message) && (
                          <p className="max-w-xs text-xs text-muted">
                            {job.rejectionReason ||
                              job.result?.message ||
                              job.message}
                          </p>
                        )}
                        {renderSlipButton(job)}
                        {job.status === "completed" &&
                          (job.slipAvailable === false || job.hasSlip === false) && (
                            <span className="text-xs text-muted">
                              Slip unavailable
                            </span>
                          )}
                        {job.status !== "completed" && (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-2 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <span>
            {pagination.total === 0
              ? "No jobs"
              : `Page ${page} of ${totalPages} · ${pagination.total} job${
                  pagination.total === 1 ? "" : "s"
                }`}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              aria-label="Previous page"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1 || listLoading}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 disabled:opacity-50"
            >
              <ChevronLeft className="size-4" />
              Previous
            </button>
            <button
              type="button"
              aria-label="Next page"
              onClick={() =>
                setPage((current) => Math.min(totalPages, current + 1))
              }
              disabled={page >= totalPages || listLoading}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 disabled:opacity-50"
            >
              Next
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      </section>

      <ConfirmModal
        open={confirmOpen}
        title={`Submit ${parsed.uniqueIds.length} tracking ID${
          parsed.uniqueIds.length === 1 ? "" : "s"
        }?`}
        tone="primary"
        confirmLabel="Pay & submit"
        loadingLabel="Submitting..."
        loading={submitting}
        onCancel={() => {
          if (!submitting) setConfirmOpen(false);
        }}
        onConfirm={handleConfirmSubmit}
        message={
          <div className="space-y-3">
            <p>
              One request and one wallet debit will be created for each unique
              tracking ID. If your balance cannot cover the whole batch, nothing
              is submitted and nothing is charged.
            </p>
            <div className="space-y-1 rounded-xl border border-line bg-surface-2 p-3 text-sm">
              <div className="flex justify-between gap-4">
                <span>Service</span>
                <span className="text-right font-medium text-ink">
                  {service.name}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span>Unique tracking IDs</span>
                <span className="font-medium text-ink">
                  {parsed.uniqueIds.length}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span>Price per ID</span>
                <span className="text-ink">{formatNaira(unitPrice)}</span>
              </div>
              <div className="flex justify-between gap-4 border-t border-line pt-1">
                <span>Total</span>
                <span className="font-semibold text-ink">{formatNaira(total)}</span>
              </div>
              {walletBalance !== null && (
                <div className="flex justify-between gap-4">
                  <span>Wallet balance</span>
                  <span className="text-ink">{formatNaira(walletBalance)}</span>
                </div>
              )}
            </div>
            <div className="max-h-32 overflow-y-auto rounded-xl border border-line bg-app p-2 font-mono text-[11px] text-muted">
              {parsed.uniqueIds.slice(0, 8).map((id) => (
                <div key={id} className="break-all py-0.5">
                  {maskTrackingIdPreview(id)}
                </div>
              ))}
              {parsed.uniqueIds.length > 8 && (
                <div className="pt-1">+{parsed.uniqueIds.length - 8} more</div>
              )}
            </div>
            <p className="text-xs text-muted">
              Tracking IDs are stored encrypted. They stay masked in lists,
              status checks, and CSV exports.
            </p>
          </div>
        }
      />

      <ConfirmModal
        open={Boolean(slipJob)}
        title="Download official slip"
        tone="primary"
        confirmLabel={`Pay ${formatNaira(Number(slipJob?.slipFee) || 0)} & download`}
        loadingLabel="Charging wallet..."
        loading={Boolean(slipJob) && slipLoadingId === slipJob?.id}
        onCancel={() => {
          if (!slipLoadingId) setSlipJob(null);
        }}
        onConfirm={() => handleDownloadSlip(slipJob, { confirmed: true })}
        message={
          <div className="space-y-3">
            <p>
              Downloading this official slip costs a one-time fee of{" "}
              <strong className="text-ink">
                {formatNaira(Number(slipJob?.slipFee) || 0)}
              </strong>{" "}
              from your wallet. This fee is charged once per job; downloading
              the same slip again later is free.
            </p>
            <div className="space-y-1 rounded-xl border border-line bg-surface-2 p-3 text-sm">
              <div className="flex justify-between gap-3">
                <span>Tracking ID</span>
                <span className="font-mono text-xs text-ink">
                  {slipJob?.trackingIdMasked ||
                    slipJob?.maskedTrackingId ||
                    "[REDACTED]"}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span>Wallet balance</span>
                <span className="text-ink">
                  {walletBalance === null ? "Loading..." : formatNaira(walletBalance)}
                </span>
              </div>
            </div>
            <p className="text-xs text-muted">
              Only the owner of a completed job can download its slip.
            </p>
          </div>
        }
      />
    </div>
  );
};

BulkJobPage.propTypes = {
  service: PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    description: PropTypes.string,
    category: PropTypes.string,
    icon: PropTypes.elementType,
    costPrice: PropTypes.number,
    priceMock: PropTypes.number,
    bulk: PropTypes.shape({
      enabled: PropTypes.bool,
      maxIdsPerSubmission: PropTypes.number,
      trackingIdPattern: PropTypes.string,
      slipFee: PropTypes.number,
    }),
  }).isRequired,
};

export default BulkJobPage;
