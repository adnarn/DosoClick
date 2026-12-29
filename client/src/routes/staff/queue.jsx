import { useState, useEffect, useCallback } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  RefreshCw,
  Search,
  User,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useApi } from "@/contexts/ApiContext";
import { toast } from "react-toastify";
import ConfirmModal from "@/components/ConfirmModal";
import { cn } from "@/utils/cn";
import {
  getBulkServiceDefinition,
  getServiceById,
} from "@/config/services";

const STATUS_LABELS = {
  pending: "Pending",
  processing: "Processing",
  completed: "Completed",
  rejected: "Rejected",
};

const STATUS_CLASSES = {
  pending: "bg-amber-500/10 text-amber-500",
  processing: "bg-sky-500/10 text-sky-500",
  completed: "bg-emerald-500/10 text-emerald-500",
  rejected: "bg-rose-500/10 text-rose-500",
};

const PAGE_SIZE = 10;
const BULK_MAX_SLIP_BYTES = 10 * 1024 * 1024;
const isBulkRequest = (request) =>
  Boolean(request?.isBulkJob) || request?.requestType === "bulk_job";
const isPinRequest = (request) =>
  request?.resultType === "pin" ||
  getServiceById(request?.serviceId)?.resultType === "pin";
const getBulkDefinitionForRequest = (request) =>
  getBulkServiceDefinition(request?.serviceId) ||
  getBulkServiceDefinition("nimc-nin-personalization");
const getBulkMaskedInput = (request) => {
  if (!request) return "[REDACTED]";
  const key = request.inputKey || getBulkDefinitionForRequest(request)?.inputKey;
  return (
    request.inputMasked ||
    request.maskedInput ||
    request.trackingIdMasked ||
    request.maskedTrackingId ||
    request.maskedInputs?.[key || "trackingId"] ||
    request.maskedInputs?.trackingId ||
    "[REDACTED]"
  );
};
const isRequestRetentionRedacted = (request) =>
  Boolean(
    request?.retentionRedacted ||
      request?.redactedByRetention ||
      request?.retention?.redacted,
  );
const retentionMessageForRequest = (request) =>
  request?.retention?.message ||
  "Input and result details were redacted by the retention policy.";
const copyTextToClipboard = async (text) => {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  return false;
};
const EMPTY_STATS = {
  pending: 0,
  processing: 0,
  completed: 0,
  rejected: 0,
  pendingTooLong: 0,
};

export default function StaffQueuePage() {
  const { currentUser } = useAuth();
  const { get, post, mockMode, apiConfigured } = useApi();

  const [requests, setRequests] = useState([]);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [service, setService] = useState("");
  const [status, setStatus] = useState("");
  const [minAgeHours, setMinAgeHours] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [completionRequest, setCompletionRequest] = useState(null);
  const [completionSerial, setCompletionSerial] = useState("");
  const [completionPin, setCompletionPin] = useState("");
  const [completionSubmitting, setCompletionSubmitting] = useState(false);
  const [bulkCompletionRequest, setBulkCompletionRequest] = useState(null);
  const [bulkSlipFile, setBulkSlipFile] = useState(null);
  const [bulkResultName, setBulkResultName] = useState("");
  const [bulkNin, setBulkNin] = useState("");
  const [bulkDateOfBirth, setBulkDateOfBirth] = useState("");
  const [bulkOldTrackingId, setBulkOldTrackingId] = useState("");
  const [bulkNote, setBulkNote] = useState("");
  const [bulkError, setBulkError] = useState("");
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [inputConfirm, setInputConfirm] = useState(null);
  const [inputAccessLoading, setInputAccessLoading] = useState(false);
  const [inputAccessError, setInputAccessError] = useState("");
  const [revealedInput, setRevealedInput] = useState(null);

  const isStaff = currentUser?.role === "staff" || currentUser?.role === "admin";
  const canAccessInputs = (request) => {
    if (!request || !currentUser) return false;
    if (currentUser.role === "admin") return true;
    return Boolean(
      currentUser.role === "staff" &&
        request.claimedBy &&
        String(request.claimedBy) === String(currentUser.id),
    );
  };

  const loadQueue = useCallback(
    async ({ silent = false } = {}) => {
      if (!mockMode && !apiConfigured) {
        setError("API is not configured. Set VITE_API_URL in client/.env.");
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_SIZE),
        });
        if (service) params.set("service", service);
        if (status) params.set("status", status);
        if (minAgeHours !== "") params.set("minAgeHours", minAgeHours);
        if (search) params.set("search", search);

        const [data, statsData] = await Promise.all([
          get(`/staff/queue?${params.toString()}`),
          get("/staff/queue/stats"),
        ]);
        const items = Array.isArray(data) ? data : data?.requests || [];
        setRequests(items);
        setStats(statsData?.stats || EMPTY_STATS);
        setPagination(
          data?.pagination || {
            page,
            limit: PAGE_SIZE,
            total: items.length,
            totalPages: items.length ? 1 : 0,
          },
        );
      } catch (loadError) {
        setError(loadError?.message || "Failed to load queue.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiConfigured, get, minAgeHours, mockMode, page, search, service, status],
  );

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const handleClaim = async (id) => {
    try {
      await post(`/staff/queue/${id}/claim`, {}, { auth: true });
      toast.success("Request claimed.");
      loadQueue();
    } catch (err) {
      toast.error(err?.message || "Failed to claim request.");
    }
  };

  const requestInputAccess = (request, action) => {
    if (inputAccessLoading) return;
    setInputAccessError("");
    setInputConfirm({ request, action });
  };

  const closeInputConfirm = () => {
    if (!inputAccessLoading) setInputConfirm(null);
  };

  const handleConfirmInputAccess = async () => {
    if (!inputConfirm || inputAccessLoading) return;
    const { request, action } = inputConfirm;
    setInputAccessLoading(true);
    setInputAccessError("");
    try {
      const endpoint =
        action === "copy"
          ? `/staff/queue/${request.id}/copy-input`
          : `/staff/queue/${request.id}/reveal-input`;
      const response = await post(endpoint, {}, { auth: true });
      const inputKey =
        response?.inputKey || request.inputKey || (isBulkRequest(request) ? "trackingId" : "input");
      const inputs =
        response?.inputs && typeof response.inputs === "object"
          ? response.inputs
          : { [inputKey]: response?.input ?? "" };
      const input = String(response?.input ?? inputs?.[inputKey] ?? "");
      if (action === "copy") {
        const copied = await copyTextToClipboard(input);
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
          requestId: request.id,
          reference: request.reference || request.id,
          serviceId: request.serviceId,
          isBulk: isBulkRequest(request),
          inputKey,
          input,
          inputs,
          form: response?.form || null,
        });
      }
    } catch (accessError) {
      const message =
        accessError?.message || "Unable to access the full input.";
      setInputAccessError(message);
      toast.error(message);
    } finally {
      setInputAccessLoading(false);
      setInputConfirm(null);
    }
  };

  const inputAccessLabelFor = (request, key) => {
    if (isBulkRequest(request)) {
      const definition = getBulkDefinitionForRequest(request);
      if (
        !key ||
        key === definition?.inputKey ||
        key === request?.inputKey ||
        key === "trackingId" ||
        key === "nin" ||
        key === "input"
      ) {
        return definition?.inputLabel || "Input";
      }
    }
    const service = getServiceById(request?.serviceId);
    const field = (service?.inputs || []).find(
      (entry) => (entry.name || entry.key) === key,
    );
    return field?.label || key || "Input";
  };

  const openBulkCompletion = (request) => {
    setBulkCompletionRequest(request);
    setBulkSlipFile(null);
    setBulkResultName("");
    setBulkNin("");
    setBulkDateOfBirth("");
    setBulkOldTrackingId("");
    setBulkNote("");
    setBulkError("");
  };

  const closeBulkCompletion = () => {
    if (bulkSubmitting) return;
    setBulkCompletionRequest(null);
    setBulkSlipFile(null);
    setBulkDateOfBirth("");
    setBulkOldTrackingId("");
    setBulkError("");
  };

  const handleComplete = async (request) => {
    if (isBulkRequest(request)) {
      openBulkCompletion(request);
      return;
    }

    if (isPinRequest(request)) {
      setCompletionSerial("");
      setCompletionPin("");
      setCompletionRequest(request);
      return;
    }

    const title = window.prompt("Enter a completion title for this request:");
    if (!title) return;
    try {
      await post(
        `/staff/queue/${request.id}/complete`,
        { result: { title, message: "Manual fulfilment completed." } },
        { auth: true },
      );
      toast.success("Request completed.");
      loadQueue();
    } catch (err) {
      toast.error(err?.message || "Failed to complete request.");
    }
  };

  const handlePinComplete = async (event) => {
    event.preventDefault();
    const serial = completionSerial.trim();
    const pin = completionPin.trim();
    if (!completionRequest || !serial || !pin) return;

    setCompletionSubmitting(true);
    try {
      await post(
        `/staff/queue/${completionRequest.id}/complete`,
        { result: { serial, pin } },
        { auth: true },
      );
      toast.success("Request completed.");
      setCompletionRequest(null);
      setCompletionSerial("");
      setCompletionPin("");
      loadQueue();
    } catch (err) {
      toast.error(err?.message || "Failed to complete request.");
    } finally {
      setCompletionSubmitting(false);
    }
  };

  const handleBulkComplete = async (event) => {
    event.preventDefault();
    if (!bulkCompletionRequest || bulkSubmitting) return;
    const definition = getBulkDefinitionForRequest(bulkCompletionRequest);
    const requiresSlip = definition?.requiresSlip !== false;
    const requiresDob = Boolean(definition?.requiresDateOfBirth);
    const requiresMessage = Boolean(definition?.requiresMessage);
    const resultFields = definition?.resultFields || [];
    const isRequiredField = (key) =>
      resultFields.some(
        (field) => field.key === key && field.optional === false,
      );
    const requiresNin = isRequiredField("nin");
    const requiresOldTrackingId = isRequiredField("oldTrackingId");
    const file = bulkSlipFile;
    if (requiresSlip && !file) {
      setBulkError("Upload the official slip PDF before completing this job.");
      return;
    }
    if (file) {
      const fileName = file.name || "";
      if (requiresSlip && !/\.pdf$/i.test(fileName)) {
        setBulkError("The official slip must be a PDF file.");
        return;
      }
      if (!requiresSlip && !/\.(pdf|jpg|png)$/i.test(fileName)) {
        setBulkError("The result file must be a PDF, JPG, or PNG file.");
        return;
      }
      if (file.size > BULK_MAX_SLIP_BYTES) {
        setBulkError(
          requiresSlip
            ? "The official slip PDF must be 10 MB or smaller."
            : "The result file must be 10 MB or smaller.",
        );
        return;
      }
    }
    const name = bulkResultName.trim();
    const nin = bulkNin.trim();
    const dateOfBirth = bulkDateOfBirth.trim();
    const oldTrackingId = bulkOldTrackingId.trim();
    if (name && !/^[A-Za-z][A-Za-z\s'-]{1,79}$/.test(name)) {
      setBulkError("Enter a valid name (2-80 letters).");
      return;
    }
    if (requiresOldTrackingId && !oldTrackingId) {
      setBulkError("Enter the old tracking ID.");
      return;
    }
    if (oldTrackingId && !/^[A-Za-z0-9-]{4,60}$/.test(oldTrackingId)) {
      setBulkError("Enter a valid old tracking ID.");
      return;
    }
    if (requiresNin && !nin) {
      setBulkError("Enter the NIN.");
      return;
    }
    if (nin && !/^\d{11}$/.test(nin)) {
      setBulkError("Enter a valid 11-digit NIN.");
      return;
    }
    if (requiresDob && !dateOfBirth) {
      setBulkError("Enter the date of birth.");
      return;
    }
    if (dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      setBulkError("Enter a valid date of birth (YYYY-MM-DD).");
      return;
    }
    if (requiresMessage && !bulkNote.trim()) {
      setBulkError("Enter a message for the customer.");
      return;
    }

    const formData = new FormData();
    if (file) formData.append("file", file);
    formData.append(
      "result",
      JSON.stringify({
        title: definition?.completionTitle || "NIN Personalization completed",
        message:
          bulkNote.trim() ||
          (requiresSlip ? "Official slip uploaded." : "Validation completed."),
      }),
    );
    if (name) formData.append("name", name);
    if (nin) formData.append("nin", nin);
    if (dateOfBirth) formData.append("dateOfBirth", dateOfBirth);
    if (oldTrackingId) formData.append("oldTrackingId", oldTrackingId);

    setBulkSubmitting(true);
    setBulkError("");
    try {
      await post(
        `/staff/queue/${bulkCompletionRequest.id}/complete`,
        formData,
        { auth: true },
      );
      toast.success(
        requiresSlip
          ? "Bulk job completed with the official slip."
          : "Bulk job completed.",
      );
      setBulkCompletionRequest(null);
      setBulkSlipFile(null);
      setBulkResultName("");
      setBulkNin("");
      setBulkDateOfBirth("");
      setBulkOldTrackingId("");
      setBulkNote("");
      loadQueue();
    } catch (err) {
      setBulkError(err?.message || "Failed to complete bulk job.");
    } finally {
      setBulkSubmitting(false);
    }
  };

  const handleReject = async (id, { bulk = false } = {}) => {
    const reason = window.prompt(
      bulk
        ? "Enter a reason for rejecting this bulk job. The customer will be refunded once:"
        : "Enter a reason for failure:",
    );
    if (!reason) return;
    try {
      await post(`/staff/queue/${id}/reject`, { reason }, { auth: true });
      toast.success("Request marked failed and refunded.");
      loadQueue();
    } catch (err) {
      toast.error(err?.message || "Failed to update request.");
    }
  };

  const handleSearch = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchText.trim());
  };

  const updateFilter = (setter) => (event) => {
    setter(event.target.value);
    setPage(1);
  };

  const bulkModalDefinition = bulkCompletionRequest
    ? getBulkDefinitionForRequest(bulkCompletionRequest)
    : null;
  const bulkResultKeys = new Set(
    (bulkModalDefinition?.resultFields || []).map((field) => field.key),
  );
  const bulkModalRequiresSlip = bulkModalDefinition?.requiresSlip !== false;
  const bulkModalRequiresDob = Boolean(
    bulkModalDefinition?.requiresDateOfBirth,
  );
  const bulkModalRequiresMessage = Boolean(
    bulkModalDefinition?.requiresMessage,
  );
  const bulkModalIsRequiredField = (key) =>
    (bulkModalDefinition?.resultFields || []).some(
      (field) => field.key === key && field.optional === false,
    );
  const bulkModalRequiresNin = bulkModalIsRequiredField("nin");
  const bulkModalRequiresOldTrackingId =
    bulkModalIsRequiredField("oldTrackingId");

  const revealedInputEntries = revealedInput
    ? Object.entries(revealedInput.inputs || {}).filter(
        ([, value]) => value !== undefined && value !== null && value !== "",
      )
    : [];
  const inputConfirmLabel = inputConfirm
    ? isBulkRequest(inputConfirm.request)
      ? getBulkDefinitionForRequest(inputConfirm.request)?.inputLabel || "input"
      : "request input"
    : "input";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            Staff queue
          </span>
          <h1 className="title">Manual fulfilment</h1>
          <p className="text-sm text-muted">
            Review, claim, and complete manual service requests.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadQueue({ silent: true })}
            disabled={loading || refreshing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
          >
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
            Refresh
          </button>
        </div>
      </div>

      {mockMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          Mock mode is on. Queue data is demo data only.
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          {error}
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

      <div
        aria-label="Queue status counters"
        className="grid grid-cols-2 gap-3 sm:grid-cols-5"
      >
        {["pending", "processing", "completed", "rejected"].map((key) => (
          <div key={key} className="rounded-xl border border-line bg-surface p-3">
            <div className="text-xs text-muted">{STATUS_LABELS[key]}</div>
            <div className="mt-1 text-xl font-semibold text-ink">
              {stats[key]}
            </div>
          </div>
        ))}
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
          <div className="text-xs text-rose-400">Pending too long</div>
          <div className="mt-1 text-xl font-semibold text-rose-400">
            {stats.pendingTooLong}
          </div>
        </div>
      </div>

      <div
        aria-label="Queue filters"
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Service
          <input
            aria-label="Filter by service"
            value={service}
            onChange={updateFilter(setService)}
            placeholder="All services"
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Status
          <select
            aria-label="Filter by status"
            value={status}
            onChange={updateFilter(setStatus)}
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          >
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Minimum age (hours)
          <input
            aria-label="Filter by minimum age in hours"
            type="number"
            min="0"
            value={minAgeHours}
            onChange={updateFilter(setMinAgeHours)}
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          />
        </label>
        <form onSubmit={handleSearch} className="flex flex-col gap-1">
          <label htmlFor="queue-reference-search" className="text-xs font-medium text-muted">
            Search by reference
          </label>
          <div className="flex gap-2">
            <input
              id="queue-reference-search"
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-app px-3 text-sm text-ink"
            />
            <button
              type="submit"
              aria-label="Search queue"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-line px-3 text-muted hover:bg-surface-2"
            >
              <Search className="size-4" />
            </button>
          </div>
        </form>
      </div>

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
                  {inputAccessLabelFor(
                    { serviceId: revealedInput.serviceId, isBulkJob: revealedInput.isBulk },
                    key,
                  )}
                </dt>
                <dd className="mt-1 break-all font-mono text-sm text-ink">
                  {typeof value === "object" ? JSON.stringify(value) : String(value)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        <table className="w-full text-sm divide-y divide-line">
          <thead className="bg-surface-2">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Service</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Amount</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Masked inputs</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Claimed by</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Status</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Actions</th>
            </tr>
          </thead>
          <tbody>
            {requests.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted">
                  No requests in this view.
                </td>
              </tr>
            ) : (
              requests.map((req) => (
                <tr
                  key={req.id}
                  className="hover:bg-surface-2 transition-colors"
                >
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
                      <span>{req.serviceName}</span>
                      {isBulkRequest(req) && (
                        <span className="inline-flex rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">
                          Bulk job
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted">{req.serviceId}</div>
                    <div className="mt-1 break-all font-mono text-[11px] text-muted">
                      {req.reference || "No reference"}
                    </div>
                    {req.pendingTooLong && (
                      <span className="mt-1 inline-flex rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-400">
                        Pending too long
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs text-muted">
                      {formatNaira(req.amount)} {req.currency}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {isBulkRequest(req) ? (
                      <div className="text-xs">
                        <span className="text-muted">
                          {getBulkDefinitionForRequest(req)?.inputLabel ||
                            "Tracking ID"}
                          :{" "}
                        </span>
                        <span className="font-mono text-ink">
                          {getBulkMaskedInput(req)}
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs text-muted">
                        {req.maskedInputs && Object.keys(req.maskedInputs).length > 0 ? (
                          Object.entries(req.maskedInputs)
                            .map(
                              ([key, value]) => `${key}: ${value}`,
                            )
                            .join(" · ")
                        ) : (
                          "—"
                        )}
                      </div>
                    )}
                    {isRequestRetentionRedacted(req) && (
                      <p
                        role="note"
                        className="mt-1 max-w-[220px] text-[11px] text-amber-500"
                      >
                        {retentionMessageForRequest(req)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {req.claimedBy ? (
                      <div className="flex items-center gap-2">
                        <User className="size-4 text-muted" />
                        <span className="text-xs text-muted">{req.claimedBy.slice(0, 8)}…</span>
                      </div>
                    ) : (
                      <span className="text-xs text-muted">Unclaimed</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium",
                        STATUS_CLASSES[req.status] || "bg-surface-2 text-muted",
                      )}
                    >
                      {STATUS_LABELS[req.status] || req.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1.5">
                      {req.status === "pending" && !req.claimedBy && isStaff ? (
                        <button
                          type="button"
                          onClick={() => handleClaim(req.id)}
                          disabled={loading}
                          className="h-8 px-3 rounded-lg text-xs font-medium bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-60"
                        >
                          Claim
                        </button>
                      ) : req.status === "processing" && req.claimedBy === currentUser?.id ? (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => handleComplete(req)}
                            disabled={loading}
                            className="h-8 px-3 rounded-lg text-xs font-medium bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-60"
                          >
                            Complete
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleReject(req.id, { bulk: isBulkRequest(req) })
                            }
                            disabled={loading}
                            className="h-8 px-3 rounded-lg text-xs font-medium bg-rose-500 text-white hover:bg-rose-600 disabled:opacity-60"
                          >
                            Mark failed
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                      {canAccessInputs(req) &&
                        !isRequestRetentionRedacted(req) && (
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              onClick={() => requestInputAccess(req, "reveal")}
                              disabled={inputAccessLoading}
                              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-line bg-app px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
                            >
                              <Eye className="size-3.5" />
                              Reveal input
                            </button>
                            <button
                              type="button"
                              onClick={() => requestInputAccess(req, "copy")}
                              disabled={inputAccessLoading}
                              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-line bg-app px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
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

      <div className="flex items-center justify-between gap-3 text-xs text-muted">
        <span>
          {pagination.total === 0
            ? "No requests"
            : `Page ${page} of ${pagination.totalPages} · ${pagination.total} requests`}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="Previous page"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1 || loading}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-line px-3 disabled:opacity-50"
          >
            <ChevronLeft className="size-4" />
            Previous
          </button>
          <button
            type="button"
            aria-label="Next page"
            onClick={() =>
              setPage((current) => Math.min(pagination.totalPages, current + 1))
            }
            disabled={page >= pagination.totalPages || loading}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-line px-3 disabled:opacity-50"
          >
            Next
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      {completionRequest && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pin-completion-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handlePinComplete}
            className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-surface p-6"
          >
            <div>
              <h2 id="pin-completion-title" className="text-lg font-semibold text-ink">
                Complete PIN request
              </h2>
              <p className="mt-1 text-sm text-muted">
                Enter the serial and PIN. These values are encrypted when saved.
              </p>
            </div>
            <label className="flex flex-col gap-1 text-sm font-medium text-muted">
              Serial
              <input
                aria-label="Serial"
                type="text"
                autoComplete="off"
                maxLength={200}
                required
                value={completionSerial}
                onChange={(event) => setCompletionSerial(event.target.value)}
                className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-muted">
              PIN
              <input
                aria-label="PIN"
                type="password"
                autoComplete="new-password"
                maxLength={500}
                required
                value={completionPin}
                onChange={(event) => setCompletionPin(event.target.value)}
                className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCompletionRequest(null)}
                disabled={completionSubmitting}
                className="h-10 rounded-lg border border-line px-4 text-sm text-ink disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  completionSubmitting ||
                  !completionSerial.trim() ||
                  !completionPin.trim()
                }
                className="h-10 rounded-lg bg-emerald-500 px-4 text-sm font-medium text-white disabled:opacity-60"
              >
                {completionSubmitting ? "Completing..." : "Complete request"}
              </button>
            </div>
          </form>
        </div>
      )}

      {bulkCompletionRequest && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-completion-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handleBulkComplete}
            className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-line bg-surface p-6"
          >
            <div>
              <h2
                id="bulk-completion-title"
                className="text-lg font-semibold text-ink"
              >
                {bulkModalRequiresSlip
                  ? "Complete bulk job with official slip"
                  : "Complete bulk job"}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {bulkModalRequiresSlip
                  ? "Upload the official NIMC slip PDF. The app never generates or edits slips. The customer can download this slip after completion."
                  : bulkModalRequiresOldTrackingId
                    ? "Enter the old tracking ID, NIN, and customer message. Result details are saved encrypted/masked, and a result file is optional."
                    : "Enter the validation result. Date of birth and message are saved encrypted/masked, and a result file is optional."}
              </p>
              <div className="mt-2 rounded-lg border border-line bg-app px-3 py-2 text-xs">
                <span className="text-muted">
                  {getBulkDefinitionForRequest(bulkCompletionRequest)?.inputLabel ||
                    "Tracking ID"}
                  :{" "}
                </span>
                <span className="font-mono text-ink">
                  {getBulkMaskedInput(bulkCompletionRequest)}
                </span>
              </div>
            </div>

            {bulkError && (
              <p
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300"
              >
                {bulkError}
              </p>
            )}

            <label className="flex flex-col gap-1 text-sm font-medium text-muted">
              {bulkModalRequiresSlip ? (
                <>
                  Official slip (PDF) <span className="text-rose-400">*</span>
                </>
              ) : (
                "Result file (optional)"
              )}
              <input
                aria-label={
                  bulkModalRequiresSlip ? "Official slip PDF" : "Result file"
                }
                type="file"
                accept={
                  bulkModalRequiresSlip
                    ? ".pdf,application/pdf"
                    : ".pdf,.jpg,.png,application/pdf,image/jpeg,image/png"
                }
                onChange={(event) => {
                  setBulkSlipFile(event.target.files?.[0] || null);
                  setBulkError("");
                }}
                className="block w-full cursor-pointer rounded-lg border border-line bg-app px-3 py-2 text-sm text-ink file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
              <span className="text-xs font-normal text-muted">
                {bulkModalRequiresSlip ? "PDF only" : "PDF, JPG, or PNG"}, up to
                10 MB.{" "}
                {bulkSlipFile
                  ? `Selected: ${bulkSlipFile.name}`
                  : "No file selected."}
              </span>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              {bulkResultKeys.has("name") && (
                <label className="flex flex-col gap-1 text-sm font-medium text-muted">
                  Name (optional)
                  <input
                    aria-label="Recipient name"
                    type="text"
                    autoComplete="off"
                    maxLength={80}
                    value={bulkResultName}
                    onChange={(event) => setBulkResultName(event.target.value)}
                    placeholder="As shown on the slip"
                    className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
                  />
                </label>
              )}
              {bulkResultKeys.has("nin") && (
                <label className="flex flex-col gap-1 text-sm font-medium text-muted">
                  {bulkModalRequiresNin ? (
                    <>
                      NIN <span className="text-rose-400">*</span>
                    </>
                  ) : (
                    "NIN (optional)"
                  )}
                  <input
                    aria-label="Recipient NIN"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={11}
                    value={bulkNin}
                    onChange={(event) => setBulkNin(event.target.value)}
                    placeholder="11-digit NIN"
                    className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
                  />
                </label>
              )}
              {bulkResultKeys.has("dateOfBirth") && (
                <label className="flex flex-col gap-1 text-sm font-medium text-muted">
                  {bulkModalRequiresDob ? (
                    <>
                      Date of birth <span className="text-rose-400">*</span>
                    </>
                  ) : (
                    "Date of birth (optional)"
                  )}
                  <input
                    aria-label="Date of birth"
                    type="date"
                    autoComplete="off"
                    value={bulkDateOfBirth}
                    onChange={(event) => setBulkDateOfBirth(event.target.value)}
                    className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
                  />
                </label>
              )}
              {bulkResultKeys.has("oldTrackingId") && (
                <label className="flex flex-col gap-1 text-sm font-medium text-muted">
                  {bulkModalRequiresOldTrackingId ? (
                    <>
                      Old tracking ID <span className="text-rose-400">*</span>
                    </>
                  ) : (
                    "Old tracking ID (optional)"
                  )}
                  <input
                    aria-label="Old tracking ID"
                    type="text"
                    autoComplete="off"
                    maxLength={60}
                    value={bulkOldTrackingId}
                    onChange={(event) => setBulkOldTrackingId(event.target.value)}
                    placeholder="Previous tracking ID"
                    className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
                  />
                </label>
              )}
            </div>

            <label className="flex flex-col gap-1 text-sm font-medium text-muted">
              {bulkModalRequiresMessage ? (
                <>
                  Message for the customer{" "}
                  <span className="text-rose-400">*</span>
                </>
              ) : (
                "Message for the customer (optional)"
              )}
              <input
                aria-label="Completion message"
                type="text"
                autoComplete="off"
                maxLength={500}
                value={bulkNote}
                onChange={(event) => setBulkNote(event.target.value)}
                placeholder={
                  bulkModalRequiresSlip
                    ? "Official slip uploaded."
                    : bulkModalRequiresMessage
                      ? "IPE clearance completed."
                      : "Validation completed."
                }
                className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
              />
            </label>

            <p className="text-xs text-muted">
              Result details are encrypted and masked in lists. Staff can never
              see or download the customer&apos;s copy of the slip.
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closeBulkCompletion}
                disabled={bulkSubmitting}
                className="h-10 rounded-lg border border-line px-4 text-sm text-ink disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  bulkSubmitting ||
                  (bulkModalRequiresSlip && !bulkSlipFile)
                }
                className="h-10 rounded-lg bg-emerald-500 px-4 text-sm font-medium text-white disabled:opacity-60"
              >
                {bulkSubmitting
                  ? bulkModalRequiresSlip
                    ? "Uploading..."
                    : "Submitting..."
                  : bulkModalRequiresSlip
                    ? "Complete with official slip"
                    : "Complete job"}
              </button>
            </div>
          </form>
        </div>
      )}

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
                full unmasked {inputConfirmLabel} for{" "}
                {inputConfirm.request?.reference || inputConfirm.request?.id}.
              </p>
              <p className="text-xs text-muted">
                Only the assigned staff member or an admin can access inputs.
                This action is recorded in the audit log and rate limited.
              </p>
            </div>
          }
        />
      )}

      <div className="mt-4 text-xs text-muted">
        Staff members can view pending requests and their own assigned requests.
        Inputs are masked and claims are atomic.
      </div>
    </div>
  );
}

const formatNaira = (amount) => {
  if (amount === null || amount === undefined) return "—";
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 0,
  }).format(Number(amount));
};
