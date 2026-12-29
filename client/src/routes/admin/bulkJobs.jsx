import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  FileText,
  RefreshCw,
  Search,
  Wallet,
} from "lucide-react";
import { toast } from "react-toastify";

import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/contexts/ApiContext";
import { getBulkServiceDefinition, services } from "@/config/services";
import { formatNaira } from "@/utils/formatNaira";

const PAGE_SIZE = 10;

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "processing", label: "Processing (includes pending)" },
  { value: "pending", label: "Pending" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed / refunded" },
];

const STATUS_LABEL = {
  pending: "Pending",
  processing: "Processing",
  completed: "Completed",
  rejected: "Rejected",
  refunded: "Refunded",
};

const STATUS_CLASS = {
  pending: "bg-amber-500/10 text-amber-500",
  processing: "bg-sky-500/10 text-sky-500",
  completed: "bg-emerald-500/10 text-emerald-500",
  rejected: "bg-rose-500/10 text-rose-400",
  refunded: "bg-rose-500/10 text-rose-400",
};

const EMPTY_STATS = Object.freeze({
  total: 0,
  pending: 0,
  inProgress: 0,
  processing: 0,
  completed: 0,
  failed: 0,
});

const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");

const isJobRetentionRedacted = (job) =>
  Boolean(
    job?.retentionRedacted ||
      job?.redactedByRetention ||
      job?.retention?.redacted,
  );

const retentionMessageForJob = (job) =>
  job?.retention?.message ||
  "Input and result details were redacted by the retention policy.";

const copyWithFallback = async (text) => {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy copy path.
  }
  try {
    if (typeof document === "undefined") return false;
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied =
      typeof document.execCommand === "function"
        ? document.execCommand("copy")
        : false;
    textarea.remove();
    return copied;
  } catch {
    return false;
  }
};

export default function AdminBulkJobsPage() {
  const { get, post, mockMode, apiConfigured } = useApi();
  const bulkServices = useMemo(
    () => services.filter((service) => Boolean(service.bulk)),
    [],
  );
  const defaultServiceId = bulkServices[0]?.id || "nimc-nin-personalization";

  const [service, setService] = useState(defaultServiceId);
  const [status, setStatus] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [jobs, setJobs] = useState([]);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [copyingId, setCopyingId] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [inputConfirm, setInputConfirm] = useState(null);
  const [inputAccessLoading, setInputAccessLoading] = useState(false);
  const [inputAccessError, setInputAccessError] = useState("");
  const [revealedInput, setRevealedInput] = useState(null);

  const [slipFeeServiceId, setSlipFeeServiceId] = useState(defaultServiceId);
  const [slipFeeInput, setSlipFeeInput] = useState("0");
  const [slipFeeLoading, setSlipFeeLoading] = useState(false);
  const [slipFeeSaving, setSlipFeeSaving] = useState(false);

  const loadJobs = useCallback(
    async ({ silent = false } = {}) => {
      if (!mockMode && !apiConfigured) {
        setError("API is not configured. Set VITE_API_URL in client/.env.");
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          service: service || defaultServiceId,
          page: String(page),
          limit: String(PAGE_SIZE),
        });
        if (status) params.set("status", status);
        if (search.trim()) params.set("search", search.trim());
        const data = await get(`/admin/bulk-jobs?${params.toString()}`);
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
      } catch (loadError) {
        setError(loadError?.message || "Failed to load bulk jobs.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiConfigured, defaultServiceId, get, mockMode, page, search, service, status],
  );

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    const targetService = service || defaultServiceId;
    setSlipFeeServiceId(targetService);
    if (!mockMode && !apiConfigured) return undefined;
    let active = true;
    setSlipFeeLoading(true);
    get("/services")
      .then((data) => {
        if (!active) return;
        const entries = Array.isArray(data?.services) ? data.services : [];
        const entry = entries.find((item) => item.id === targetService);
        const fee = Number(entry?.bulk?.slipFee);
        setSlipFeeInput(String(Number.isFinite(fee) ? fee : 0));
      })
      .catch(() => {
        // The fee form remains usable with the last known value.
      })
      .finally(() => {
        if (active) setSlipFeeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiConfigured, defaultServiceId, get, mockMode, service]);

  const handleSearch = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchText.trim());
  };

  const handleCopyTrackingId = async (job) => {
    if (!job?.id || copyingId) return;
    setCopyingId(job.id);
    try {
      const response = await post(
        `/admin/bulk-jobs/${job.id}/copy-tracking-id`,
        {},
        { auth: true },
      );
      const inputKey = response?.inputKey || job.inputKey || "trackingId";
      const input =
        response?.trackingId ||
        response?.input ||
        response?.nin ||
        "";
      const noun =
        inputKey === "trackingId"
          ? "tracking ID"
          : inputKey === "nin"
            ? "NIN"
            : "input";
      if (!input) {
        throw new Error(`The ${noun} could not be retrieved.`);
      }
      const copied = await copyWithFallback(input);
      if (!copied) {
        toast.error(
          "Copy action was audited, but the clipboard is unavailable in this browser.",
        );
        return;
      }
      setCopiedId(job.id);
      toast.success(
        `${noun === "tracking ID" ? "Tracking ID" : noun === "NIN" ? "NIN" : "Input"} copied. Copy action was audited.`,
      );
    } catch (copyError) {
      toast.error(copyError?.message || "Failed to copy tracking ID.");
    } finally {
      setCopyingId("");
    }
  };

  const requestInputAccess = (job, action) => {
    if (!job?.id || inputAccessLoading) return;
    setInputAccessError("");
    setInputConfirm({ job, action });
  };

  const closeInputConfirm = () => {
    if (!inputAccessLoading) setInputConfirm(null);
  };

  const handleConfirmInputAccess = async () => {
    if (!inputConfirm || inputAccessLoading) return;
    const { job, action } = inputConfirm;
    setInputAccessLoading(true);
    setInputAccessError("");
    try {
      const endpoint = `/admin/bulk-jobs/${job.id}/${
        action === "copy" ? "copy-input" : "reveal-input"
      }`;
      const response = await post(endpoint, {}, { auth: true });
      const inputKey = response?.inputKey || job.inputKey || "trackingId";
      const inputs =
        response?.inputs && typeof response.inputs === "object"
          ? response.inputs
          : { [inputKey]: response?.input ?? "" };
      const input = String(
        response?.input ?? response?.trackingId ?? inputs?.[inputKey] ?? "",
      );
      if (action === "copy") {
        if (!input) {
          throw new Error("The full input could not be retrieved.");
        }
        const copied = await copyWithFallback(input);
        if (copied) {
          toast.success(
            "Full input copied. Copy action was audited and rate limited.",
          );
        } else {
          toast.error(
            "Copy action was audited, but the clipboard is unavailable in this browser.",
          );
        }
      } else {
        setRevealedInput({
          jobId: job.id,
          reference: job.reference || job.id,
          serviceId: job.serviceId,
          inputKey,
          input,
          inputs,
        });
        toast.success(
          "Full input revealed. Reveal action was audited and rate limited.",
        );
      }
    } catch (accessError) {
      const message = accessError?.message || "Unable to access the full input.";
      setInputAccessError(message);
      toast.error(message);
    } finally {
      setInputAccessLoading(false);
      setInputConfirm(null);
    }
  };

  const inputLabelFor = (job, key) => {
    const definition = getBulkServiceDefinition(job?.serviceId);
    if (
      !key ||
      key === definition?.inputKey ||
      key === job?.inputKey ||
      key === "trackingId" ||
      key === "nin" ||
      key === "input"
    ) {
      return definition?.inputLabel || "Input";
    }
    return key;
  };

  const revealedInputEntries = revealedInput
    ? Object.entries(revealedInput.inputs || {}).filter(
        ([, value]) => value !== undefined && value !== null && value !== "",
      )
    : [];

  const selectedDefinition = getBulkServiceDefinition(service);
  const inputNoun = selectedDefinition?.ui?.singular || "tracking ID";
  const maskedInputLabel =
    selectedDefinition?.inputColumnLabel ||
    (inputNoun === "tracking ID" ? "Tracking ID" : inputNoun);
  const copyButtonLabel =
    inputNoun === "tracking ID"
      ? "Copy tracking ID"
      : `Copy ${inputNoun}`;

  const handleSaveSlipFee = async (event) => {
    event.preventDefault();
    const fee = Number(slipFeeInput);
    if (!Number.isFinite(fee) || fee < 0) {
      toast.error("Enter a valid slip fee (0 or more).");
      return;
    }
    setSlipFeeSaving(true);
    try {
      const response = await post(
        "/admin/bulk-jobs/slip-fee",
        { serviceId: slipFeeServiceId, slipFee: fee },
        { auth: true },
      );
      const savedFee = Number(response?.slipFee ?? fee);
      setSlipFeeInput(String(Number.isFinite(savedFee) ? savedFee : fee));
      toast.success(
        `Slip fee set to ${formatNaira(Number.isFinite(savedFee) ? savedFee : fee)}.`,
      );
      loadJobs({ silent: true });
    } catch (saveError) {
      toast.error(saveError?.message || "Failed to update the slip fee.");
    } finally {
      setSlipFeeSaving(false);
    }
  };

  const totalPages = Math.max(1, Number(pagination.totalPages) || 1);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            Admin panel
          </span>
          <h1 className="title">Bulk tracking-ID jobs</h1>
          <p className="text-sm text-muted">
            Review bulk jobs across NIN Personalization, NIN Validation, Mod
            Validation, and IPE Clearance, copy encrypted inputs with an audit
            record, and set the one-time slip download fee.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadJobs({ silent: true })}
          disabled={loading || refreshing}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
        >
          <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <section
        aria-label="Bulk job summary"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        {[
          { label: "Total", value: stats.total, className: "text-ink" },
          {
            label: "Processing",
            value: stats.processing,
            hint: "Includes pending",
            className: "text-sky-400",
          },
          {
            label: "Completed",
            value: stats.completed,
            className: "text-emerald-400",
          },
          { label: "Failed", value: stats.failed, className: "text-rose-400" },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-line bg-surface p-4"
          >
            <div className="text-xs text-muted">{card.label}</div>
            <div className={`mt-1 text-2xl font-semibold ${card.className}`}>
              {card.value}
            </div>
            {card.hint && (
              <div className="mt-0.5 text-[11px] text-muted">{card.hint}</div>
            )}
          </div>
        ))}
      </section>

      <form
        onSubmit={handleSaveSlipFee}
        noValidate
        aria-label="Slip fee settings"
        className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:flex-wrap sm:items-end"
      >
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            One-time slip download fee
          </span>
          <div className="flex items-center gap-2">
            <Wallet className="size-4 text-accent" />
            <select
              aria-label="Slip fee service"
              value={slipFeeServiceId}
              onChange={(event) => setSlipFeeServiceId(event.target.value)}
              className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
            >
              {bulkServices.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Slip fee (NGN)"
              type="number"
              min="0"
              step="50"
              value={slipFeeInput}
              onChange={(event) => setSlipFeeInput(event.target.value)}
              disabled={slipFeeLoading || slipFeeSaving}
              className="h-10 w-32 rounded-lg border border-line bg-app px-3 text-sm text-ink disabled:opacity-60"
            />
          </div>
          <span className="text-[11px] text-muted">
            Charged once per completed job when the owner first downloads the
            official slip. Jobs already charged keep their original fee.
          </span>
        </div>
        <button
          type="submit"
          disabled={slipFeeLoading || slipFeeSaving}
          className="inline-flex h-10 items-center justify-center rounded-lg bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent/90 disabled:opacity-60"
        >
          {slipFeeSaving ? "Saving..." : "Save slip fee"}
        </button>
      </form>

      <div
        aria-label="Bulk job filters"
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Service
          <select
            aria-label="Filter bulk jobs by service"
            value={service}
            onChange={(event) => {
              setService(event.target.value);
              setPage(1);
            }}
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          >
            {bulkServices.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Status
          <select
            aria-label="Filter bulk jobs by status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value || "all"} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <form
          onSubmit={handleSearch}
          className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2"
        >
          <label htmlFor="admin-bulk-search">
            Search {inputNoun} or reference
          </label>
          <div className="flex gap-2">
            <input
              id="admin-bulk-search"
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder={`Exact ${inputNoun} or reference`}
              className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-app px-3 text-sm text-ink"
            />
            <button
              type="submit"
              aria-label="Search bulk jobs"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line px-3 text-sm font-medium text-ink hover:bg-surface-2"
            >
              <Search className="size-4" />
              Search
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadJobs()}
            className="font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {inputAccessError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
        >
          {inputAccessError}
        </div>
      )}

      {revealedInput && (
        <section
          aria-label="Revealed full input"
          className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Revealed full input
              </h2>
              <p className="mt-1 text-xs text-muted">
                {revealedInput.reference} · Shown on screen only. This reveal
                was recorded in the audit log.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRevealedInput(null)}
              className="inline-flex min-h-8 items-center justify-center rounded-lg border border-line bg-app px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-2"
            >
              Hide revealed input
            </button>
          </div>
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            {revealedInputEntries.map(([key, value]) => (
              <div
                key={key}
                className="rounded-xl border border-line bg-surface px-3 py-2"
              >
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                  {inputLabelFor(revealedInput, key)}
                </dt>
                <dd className="mt-1 break-all font-mono text-sm text-ink">
                  {typeof value === "object"
                    ? JSON.stringify(value)
                    : String(value)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[920px] divide-y divide-line text-sm">
          <thead className="bg-surface-2">
            <tr>
              {[
                maskedInputLabel,
                "Service",
                "Customer",
                "Status",
                "Amount",
                "Slip",
                "Submitted",
                "Actions",
              ].map((heading) => (
                <th
                  key={heading}
                  className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-muted">
                  <span role="status">Loading bulk jobs...</span>
                </td>
              </tr>
            ) : jobs.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-muted">
                  {search || status
                    ? "No bulk jobs match your filters."
                    : "No bulk jobs have been submitted for this service yet."}
                </td>
              </tr>
            ) : (
              jobs.map((job) => (
                <tr
                  key={job.id}
                  className="align-top transition-colors hover:bg-surface-2/60"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 font-mono text-xs text-ink">
                      <FileText className="size-3.5 flex-shrink-0 text-muted" />
                      {job.inputMasked ||
                        job.maskedInput ||
                        job.trackingIdMasked ||
                        job.maskedTrackingId ||
                        job.maskedInputs?.[job.inputKey || "trackingId"] ||
                        job.maskedInputs?.trackingId ||
                        "[REDACTED]"}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-muted">
                      {job.reference || "No reference"}
                    </div>
                    {isJobRetentionRedacted(job) && (
                      <p
                        role="note"
                        className="mt-1 max-w-[220px] text-[11px] text-amber-500"
                      >
                        {retentionMessageForJob(job)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink">
                    {job.serviceName}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="text-ink">{job.userName || "Unknown"}</div>
                    <div className="text-muted">{job.userEmail || "—"}</div>
                    {job.claimedByName && (
                      <div className="mt-1 text-[11px] text-muted">
                        Claimed by {job.claimedByName}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        STATUS_CLASS[job.status] || "bg-surface-2 text-muted"
                      }`}
                    >
                      {STATUS_LABEL[job.status] || job.status}
                    </span>
                    {job.rejectionReason && (
                      <div className="mt-1 max-w-[180px] text-[11px] text-muted">
                        {job.rejectionReason}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink">
                    {formatNaira(job.amount)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div
                      className={
                        job.hasSlip || job.slipAvailable
                          ? "text-emerald-400"
                          : "text-muted"
                      }
                    >
                      {job.hasSlip || job.slipAvailable
                        ? "Official slip uploaded"
                        : "No slip"}
                    </div>
                    <div className="mt-1 text-[11px] text-muted">
                      {job.slipFeeCharged
                        ? `Fee ${formatNaira(job.slipFee)} paid`
                        : `Fee ${formatNaira(job.slipFee)} unpaid`}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {formatDate(job.createdAt)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyTrackingId(job)}
                        disabled={copyingId === job.id}
                        aria-label={`${copyButtonLabel} for ${job.reference || job.id}`}
                        className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-app px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
                      >
                        {copiedId === job.id ? (
                          <Check className="size-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                        {copyingId === job.id
                          ? "Copying..."
                          : copiedId === job.id
                            ? "Copied"
                            : copyButtonLabel}
                      </button>
                      {!isJobRetentionRedacted(job) && (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => requestInputAccess(job, "reveal")}
                            disabled={inputAccessLoading}
                            aria-label={`Reveal full input for ${job.reference || job.id}`}
                            className="inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-line bg-app px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
                          >
                            <Eye className="size-3.5" />
                            Reveal input
                          </button>
                          <button
                            type="button"
                            onClick={() => requestInputAccess(job, "copy")}
                            disabled={inputAccessLoading}
                            aria-label={`Copy full input for ${job.reference || job.id}`}
                            className="inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-line bg-app px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
                          >
                            <Copy className="size-3.5" />
                            Copy input
                          </button>
                        </div>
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
            disabled={page <= 1 || loading}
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
            disabled={page >= totalPages || loading}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 disabled:opacity-50"
          >
            Next
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      {inputConfirm && (
        <ConfirmModal
          open={Boolean(inputConfirm)}
          title={
            inputConfirm.action === "copy"
              ? "Copy full input"
              : "Reveal full input"
          }
          tone="danger"
          confirmLabel={
            inputConfirm.action === "copy" ? "Copy input" : "Reveal input"
          }
          loadingLabel="Working..."
          loading={inputAccessLoading}
          onCancel={closeInputConfirm}
          onConfirm={handleConfirmInputAccess}
          message={
            <div className="space-y-2">
              <p>
                This {inputConfirm.action === "copy" ? "copies" : "shows"} the
                full unmasked {inputLabelFor(inputConfirm.job)} for{" "}
                {inputConfirm.job?.reference || inputConfirm.job?.id}.
              </p>
              <p className="text-xs text-muted">
                Admin input access is recorded in the audit log and rate
                limited.
              </p>
            </div>
          }
        />
      )}
    </div>
  );
}
