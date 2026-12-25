import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, RefreshCw, X } from "lucide-react";
import { toast } from "react-toastify";

import { useApi } from "@/contexts/ApiContext";
import { getServiceById } from "@/config/services";
import PinResultReveal from "@/components/PinResultReveal";

const PAGE_SIZE = 10;
const STATUSES = ["pending", "processing", "completed", "rejected", "refunded", "cancelled"];

const formatPrice = (amount) =>
  amount === null || amount === undefined
    ? "—"
    : new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        maximumFractionDigits: 0,
      }).format(Number(amount));

const formatDate = (value) =>
  value ? new Date(value).toLocaleString() : "—";

const getErrorMessage = (error, fallback) => error?.message || fallback;

const isPinRequest = (request) =>
  request?.resultType === "pin" ||
  getServiceById(request?.serviceId)?.resultType === "pin";

const actionButtonClass =
  "inline-flex min-h-9 items-center justify-center rounded-lg px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50";

export default function AdminRequestsPage() {
  const { get, post, apiConfigured, mockMode } = useApi();
  const [requests, setRequests] = useState([]);
  const [staff, setStaff] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [service, setService] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [staffError, setStaffError] = useState("");
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [staffId, setStaffId] = useState("");
  const [acting, setActing] = useState("");
  const [completeFormOpen, setCompleteFormOpen] = useState(false);
  const [completionNote, setCompletionNote] = useState("");
  const [completionFile, setCompletionFile] = useState(null);
  const [completionSerial, setCompletionSerial] = useState("");
  const [completionPin, setCompletionPin] = useState("");
  const [confirmationAction, setConfirmationAction] = useState("");
  const [confirmationReason, setConfirmationReason] = useState("");
  const [showInputWarning, setShowInputWarning] = useState(false);
  const [fullInputs, setFullInputs] = useState(null);
  const [inputsLoading, setInputsLoading] = useState(false);

  const loadRequests = useCallback(async () => {
    if (!mockMode && !apiConfigured) {
      setError("API is not configured.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      page: String(page),
      limit: String(PAGE_SIZE),
    });
    if (service.trim()) params.set("service", service.trim());
    if (status) params.set("status", status);
    if (from) params.set("from", `${from}T00:00:00.000Z`);
    if (to) params.set("to", `${to}T23:59:59.999Z`);
    if (search) params.set("search", search);

    try {
      const response = await get(`/admin/requests?${params.toString()}`);
      const items = Array.isArray(response?.requests) ? response.requests : [];
      setRequests(items);
      setPagination(
        response?.pagination || {
          page,
          limit: PAGE_SIZE,
          total: items.length,
          totalPages: items.length ? 1 : 0,
        },
      );
    } catch (loadError) {
      const message = getErrorMessage(loadError, "Failed to load requests.");
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [apiConfigured, from, get, mockMode, page, search, service, status, to]);

  const loadDetails = useCallback(
    async (requestId) => {
      setDetailLoading(true);
      setDetailError("");
      try {
        const response = await get(`/admin/requests/${requestId}`);
        setSelectedRequest(response?.request || null);
        setTimeline(Array.isArray(response?.timeline) ? response.timeline : []);
      } catch (loadError) {
        const message = getErrorMessage(loadError, "Failed to load request details.");
        setDetailError(message);
        toast.error(message);
      } finally {
        setDetailLoading(false);
      }
    },
    [get],
  );

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (!mockMode && !apiConfigured) {
      setStaffError("API is not configured.");
      return undefined;
    }

    let active = true;
    get("/admin/users?limit=100&role=staff")
      .then((response) => {
        if (active) setStaff(Array.isArray(response?.users) ? response.users : []);
      })
      .catch((loadError) => {
        if (active) {
          setStaffError(
            getErrorMessage(loadError, "Failed to load staff members."),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [apiConfigured, get, mockMode]);

  const openRequest = async (request) => {
    setSelectedId(request.id);
    setSelectedRequest(null);
    setTimeline([]);
    setStaffId("");
    setFullInputs(null);
    setShowInputWarning(false);
    setCompleteFormOpen(false);
    setCompletionNote("");
    setCompletionFile(null);
    setCompletionSerial("");
    setCompletionPin("");
    await loadDetails(request.id);
  };

  const closeDetails = () => {
    setSelectedId("");
    setSelectedRequest(null);
    setTimeline([]);
    setFullInputs(null);
    setShowInputWarning(false);
    setConfirmationAction("");
    setCompleteFormOpen(false);
    setCompletionNote("");
    setCompletionFile(null);
    setCompletionSerial("");
    setCompletionPin("");
  };

  const refreshSelected = async () => {
    await loadRequests();
    if (selectedId) await loadDetails(selectedId);
  };

  const performAction = async (action, successMessage, actionName) => {
    setActing(actionName);
    try {
      await action();
      toast.success(successMessage);
      setConfirmationAction("");
      setConfirmationReason("");
      setCompleteFormOpen(false);
      setCompletionNote("");
      setCompletionFile(null);
      setCompletionSerial("");
      setCompletionPin("");
      await refreshSelected();
    } catch (actionError) {
      toast.error(getErrorMessage(actionError, "The request action failed."));
    } finally {
      setActing("");
    }
  };

  const handleClaim = () =>
    performAction(
      () => post(`/staff/queue/${selectedId}/claim`, {}, { auth: true }),
      "Request started.",
      "claim",
    );

  const handleReassign = () => {
    if (!staffId) return;
    return performAction(
      () =>
        post(
          `/staff/queue/${selectedId}/reassign`,
          { staffId },
          { auth: true },
        ),
      "Request assigned to staff.",
      "reassign",
    );
  };

  const handleComplete = (event) => {
    event.preventDefault();
    const isPinResult = isPinRequest(selectedRequest);
    let result;
    if (isPinResult) {
      const serial = completionSerial.trim();
      const pin = completionPin.trim();
      if (!serial || !pin) return;
      result = { serial, pin };
    } else {
      const note = completionNote.trim();
      if (!note) return;
      result = { title: "Completed", message: note };
    }

    return performAction(
      () => {
        if (!isPinResult && completionFile) {
          const form = new FormData();
          form.append("result", JSON.stringify(result));
          form.append("file", completionFile);
          return post(`/staff/queue/${selectedId}/complete`, form, {
            auth: true,
          });
        }
        return post(
          `/staff/queue/${selectedId}/complete`,
          { result },
          { auth: true },
        );
      },
      "Request marked completed.",
      "complete",
    );
  };

  const handleConfirmation = (event) => {
    event.preventDefault();
    const reason = confirmationReason.trim();
    if (!reason) return;

    if (confirmationAction === "cancel") {
      return performAction(
        () =>
          post(
            `/staff/queue/${selectedId}/reject`,
            { reason },
            { auth: true },
          ),
        "Request marked failed and refunded.",
        "reject",
      );
    }

    return performAction(
      () =>
        post(
          `/admin/service-requests/${selectedId}/refund`,
          { reason },
          { auth: true },
        ),
      "Request refunded.",
      "refund",
    );
  };

  const handleViewInputs = async () => {
    setInputsLoading(true);
    try {
      const response = await get(`/staff/queue/${selectedId}/inputs`);
      setFullInputs(response?.inputs || {});
      setShowInputWarning(false);
      toast.success("Full inputs loaded. This view has been logged.");
    } catch (inputError) {
      toast.error(getErrorMessage(inputError, "Failed to load full inputs."));
    } finally {
      setInputsLoading(false);
    }
  };

  const handleSearch = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchText.trim());
  };

  const updateDate = (setter) => (event) => {
    setter(event.target.value);
    setPage(1);
  };

  const request = selectedRequest;
  const hasSelectedRequest = Boolean(selectedId);
  const catalogueService = request?.serviceId
    ? getServiceById(request.serviceId)
    : null;
  const adminChecklist = Array.isArray(catalogueService?.adminChecklist)
    ? catalogueService.adminChecklist
    : [];
  const failureReasons = Array.isArray(catalogueService?.failureReasons)
    ? catalogueService.failureReasons
    : [];
  const requestFormFields = Array.isArray(request?.form?.fields)
    ? request.form.fields
    : [];
  const requestFormFieldLabels = new Map(
    requestFormFields.map((entry) => [entry.key, entry.label || entry.key]),
  );
  const requestUploads = Array.isArray(request?.uploads)
    ? request.uploads
    : Array.isArray(request?.form?.uploads)
      ? request.form.uploads
      : [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            Administration
          </span>
          <h2 className="title">Service requests</h2>
          <p className="text-sm text-muted">
            Review requests across all users and manage their fulfilment.
          </p>
        </div>
        <button
          type="button"
          onClick={loadRequests}
          disabled={loading}
          className={`${actionButtonClass} border border-line bg-surface text-ink`}
        >
          <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div
        aria-label="Request filters"
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Service
          <input
            aria-label="Filter by service"
            value={service}
            onChange={(event) => {
              setService(event.target.value);
              setPage(1);
            }}
            placeholder="All services"
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Status
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          >
            <option value="">All statuses</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {value[0].toUpperCase() + value.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          From
          <input
            aria-label="Filter from date"
            type="date"
            value={from}
            onChange={updateDate(setFrom)}
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          To
          <input
            aria-label="Filter to date"
            type="date"
            value={to}
            onChange={updateDate(setTo)}
            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
          />
        </label>
        <form onSubmit={handleSearch} className="flex flex-col gap-1">
          <label htmlFor="admin-request-search" className="text-xs font-medium text-muted">
            Search reference or user email
          </label>
          <div className="flex gap-2">
            <input
              id="admin-request-search"
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-app px-3 text-sm text-ink"
            />
            <button
              type="submit"
              aria-label="Search requests"
              className={`${actionButtonClass} border border-line text-muted`}
            >
              Search
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          {error}
          <button type="button" onClick={loadRequests} className="ml-3 underline">
            Retry
          </button>
        </div>
      )}
      {staffError && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          {staffError}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-2">
            <tr>
              {["Reference", "Service", "User", "Status", "Amount", "Created"].map(
                (heading) => (
                  <th key={heading} className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted">
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  Loading requests...
                </td>
              </tr>
            ) : requests.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  No requests found.
                </td>
              </tr>
            ) : (
              requests.map((item) => (
                <tr
                  key={item.id}
                  tabIndex={0}
                  aria-label={`Open request ${item.reference}`}
                  onClick={() => openRequest(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openRequest(item);
                    }
                  }}
                  className="cursor-pointer hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <td className="px-4 py-3 font-mono text-xs text-ink">{item.reference}</td>
                  <td className="px-4 py-3 text-ink">{item.serviceName}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">{item.userName}</div>
                    <div className="text-xs text-muted">{item.userEmail}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-surface-2 px-2 py-1 text-xs capitalize text-ink">
                      {item.status}
                    </span>
                    {item.pendingTooLong && (
                      <span className="ml-2 text-xs font-semibold text-rose-400">
                        Pending too long
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ink">{formatPrice(item.price)}</td>
                  <td className="px-4 py-3 text-xs text-muted">{formatDate(item.createdAt)}</td>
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
            className={`${actionButtonClass} border border-line text-muted`}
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
            className={`${actionButtonClass} border border-line text-muted`}
          >
            Next
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      {hasSelectedRequest && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Request details"
            className="h-full w-full max-w-2xl overflow-y-auto border-l border-line bg-app p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-ink">Request details</h3>
                <p className="mt-1 font-mono text-xs text-muted">
                  {request?.reference || selectedId}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close request details"
                onClick={closeDetails}
                className="rounded-lg p-2 text-muted hover:bg-surface-2"
              >
                <X className="size-5" />
              </button>
            </div>

            {detailLoading ? (
              <p role="status" className="py-8 text-sm text-muted">Loading request details...</p>
            ) : detailError ? (
              <p role="alert" className="py-8 text-sm text-rose-400">{detailError}</p>
            ) : request ? (
              <>
                <dl className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface p-4 text-sm">
                  <div><dt className="text-xs text-muted">Service</dt><dd className="mt-1 text-ink">{request.serviceName}</dd></div>
                  <div><dt className="text-xs text-muted">Status</dt><dd className="mt-1 capitalize text-ink">{request.status}</dd></div>
                  <div><dt className="text-xs text-muted">User</dt><dd className="mt-1 text-ink">{request.userName} · {request.userEmail}</dd></div>
                  <div><dt className="text-xs text-muted">Amount</dt><dd className="mt-1 text-ink">{formatPrice(request.price)}</dd></div>
                  <div><dt className="text-xs text-muted">Created</dt><dd className="mt-1 text-ink">{formatDate(request.createdAt)}</dd></div>
                  <div><dt className="text-xs text-muted">Updated</dt><dd className="mt-1 text-ink">{formatDate(request.updatedAt)}</dd></div>
                  <div className="col-span-2"><dt className="text-xs text-muted">Message</dt><dd className="mt-1 text-ink">{request.message || "—"}</dd></div>
                  <div className="col-span-2"><dt className="text-xs text-muted">Masked inputs</dt><dd className="mt-1 break-words text-ink">{Object.entries(request.maskedInputs || {}).map(([key, value]) => `${key}: ${value}`).join(" · ") || "—"}</dd></div>
                </dl>

                {requestFormFields.length > 0 && (
                  <section
                    aria-label="Submitted form fields"
                    className="mt-5 rounded-xl border border-line bg-surface p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold text-ink">
                        Submitted form fields
                      </h4>
                      <span className="text-xs text-muted">
                        {request.form?.title || request.formTitle || "Form"}
                        {request.form?.version !== null &&
                        request.form?.version !== undefined
                          ? ` · v${request.form.version}`
                          : request.formVersion !== null &&
                              request.formVersion !== undefined
                            ? ` · v${request.formVersion}`
                            : ""}
                      </span>
                    </div>
                    <dl className="mt-3 space-y-2 text-sm">
                      {requestFormFields
                        .filter((field) => field.type !== "file")
                        .map((field) => (
                          <div
                            key={field.key}
                            className="flex flex-wrap justify-between gap-2 border-b border-line/60 pb-2 last:border-b-0 last:pb-0"
                          >
                            <dt className="text-xs text-muted">
                              {field.label || field.key}
                              {field.sensitive ? (
                                <span className="ml-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                                  Sensitive
                                </span>
                              ) : null}
                            </dt>
                            <dd className="break-all text-right font-medium text-ink">
                              {request.maskedInputs?.[field.key] !== undefined
                                ? String(request.maskedInputs[field.key])
                                : "Not provided"}
                            </dd>
                          </div>
                        ))}
                    </dl>

                    {requestUploads.length > 0 && (
                      <div className="mt-4 border-t border-line pt-3">
                        <h5 className="text-xs font-semibold uppercase tracking-wide text-muted">
                          Uploaded files
                        </h5>
                        <ul className="mt-2 space-y-2">
                          {requestUploads.map((upload) => (
                            <li
                              key={upload.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-sm"
                            >
                              <span className="text-ink">
                                {requestFormFieldLabels.get(upload.fieldKey) ||
                                  upload.fieldKey}
                                {upload.sensitive ? (
                                  <span className="ml-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                                    Sensitive file
                                  </span>
                                ) : null}
                              </span>
                              {upload.deleted ? (
                                <span className="text-xs text-muted">
                                  Deleted
                                </span>
                              ) : upload.downloadUrl ? (
                                <a
                                  href={upload.downloadUrl}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                                >
                                  <Download size={13} />
                                  Download file
                                </a>
                              ) : (
                                <span className="text-xs text-muted">
                                  Unavailable
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                )}

                {requestFormFields.length === 0 &&
                  requestUploads.length > 0 && (
                    <section
                      aria-label="Uploaded files"
                      className="mt-5 rounded-xl border border-line bg-surface p-4"
                    >
                      <h4 className="font-semibold text-ink">Uploaded files</h4>
                      <ul className="mt-2 space-y-2">
                        {requestUploads.map((upload) => (
                          <li
                            key={upload.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-sm"
                          >
                            <span className="text-ink">
                              {requestFormFieldLabels.get(upload.fieldKey) ||
                                upload.fieldKey}
                            </span>
                            {upload.downloadUrl && !upload.deleted ? (
                              <a
                                href={upload.downloadUrl}
                                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                              >
                                <Download size={13} />
                                Download file
                              </a>
                            ) : (
                              <span className="text-xs text-muted">
                                Unavailable
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                {adminChecklist.length > 0 && (
                  <section
                    aria-label="Admin checklist"
                    className="mt-5 rounded-xl border border-line bg-surface p-4"
                  >
                    <h4 className="font-semibold text-ink">Admin checklist</h4>
                    <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-ink">
                      {adminChecklist.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  </section>
                )}

                {isPinRequest(request) &&
                  request.status === "completed" && (
                    <section
                      aria-label="PIN result"
                      className="mt-5 rounded-xl border border-line bg-surface p-4"
                    >
                      <h4 className="mb-2 font-semibold text-ink">PIN result</h4>
                      <PinResultReveal requestId={request.id} />
                    </section>
                  )}

                <div className="mt-5">
                  <h4 className="font-semibold text-ink">Status timeline</h4>
                  {timeline.length === 0 ? (
                    <p className="mt-2 text-sm text-muted">No timeline entries.</p>
                  ) : (
                    <ol className="mt-2 space-y-3 border-l border-line pl-4">
                      {timeline.map((entry, index) => (
                        <li key={`${entry.action}-${entry.time}-${index}`} className="text-sm">
                          <p className="font-medium text-ink">{entry.action}</p>
                          <p className="text-xs text-muted">
                            {entry.actor?.name || entry.actor?.role || "System"} · {formatDate(entry.time)}
                          </p>
                          {entry.reason && <p className="mt-1 text-xs text-muted">{entry.reason}</p>}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  {request.status === "pending" && (
                    <button
                      type="button"
                      onClick={handleClaim}
                      disabled={Boolean(acting)}
                      className={`${actionButtonClass} bg-blue-600 text-white`}
                    >
                      {acting === "claim" ? "Starting..." : "Start processing"}
                    </button>
                  )}
                  {request.status === "processing" && (
                    <>
                      <button
                        type="button"
                        onClick={() => setCompleteFormOpen((open) => !open)}
                        disabled={Boolean(acting)}
                        className={`${actionButtonClass} bg-emerald-600 text-white`}
                      >
                        Mark completed
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmationAction("cancel");
                          setConfirmationReason("");
                        }}
                        disabled={Boolean(acting)}
                        className={`${actionButtonClass} bg-rose-600 text-white`}
                      >
                        Mark failed & refund
                      </button>
                      {request.assignedTo && (
                        <div className="flex gap-2">
                          <select
                            aria-label="Assign to staff"
                            value={staffId}
                            onChange={(event) => setStaffId(event.target.value)}
                            disabled={Boolean(acting)}
                            className="h-9 rounded-lg border border-line bg-surface px-2 text-xs text-ink"
                          >
                            <option value="">Choose staff</option>
                            {staff.map((member) => (
                              <option key={member.id} value={member.id}>
                                {member.name} ({member.email})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={handleReassign}
                            disabled={Boolean(acting) || !staffId || Boolean(staffError)}
                            className={`${actionButtonClass} border border-line text-ink`}
                          >
                            {acting === "reassign" ? "Assigning..." : "Assign to staff"}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  {request.status === "completed" && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmationAction("refund");
                        setConfirmationReason("");
                      }}
                      disabled={Boolean(acting)}
                      className={`${actionButtonClass} bg-amber-600 text-white`}
                    >
                      Refund only
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowInputWarning(true);
                      setFullInputs(null);
                    }}
                    disabled={Boolean(acting) || inputsLoading}
                    className={`${actionButtonClass} border border-line text-ink`}
                  >
                    View full inputs
                  </button>
                </div>

                {completeFormOpen && request.status === "processing" && (
                  <form
                    onSubmit={handleComplete}
                    className="mt-4 space-y-3 rounded-xl border border-line bg-surface p-4"
                  >
                    {isPinRequest(request) ? (
                      <>
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                          Serial
                          <input
                            aria-label="Serial"
                            type="text"
                            autoComplete="off"
                            required
                            maxLength={200}
                            value={completionSerial}
                            onChange={(event) =>
                              setCompletionSerial(event.target.value)
                            }
                            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                          PIN
                          <input
                            aria-label="PIN"
                            type="password"
                            autoComplete="new-password"
                            required
                            maxLength={500}
                            value={completionPin}
                            onChange={(event) =>
                              setCompletionPin(event.target.value)
                            }
                            className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
                          />
                        </label>
                      </>
                    ) : (
                      <>
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                          Completion note
                          <textarea
                            aria-label="Completion note"
                            required
                            maxLength={500}
                            value={completionNote}
                            onChange={(event) =>
                              setCompletionNote(event.target.value)
                            }
                            className="min-h-24 rounded-lg border border-line bg-app p-3 text-sm text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                          Optional result file (PDF, JPG, or PNG; max 10 MB)
                          <input
                            aria-label="Completion attachment"
                            type="file"
                            accept=".pdf,.jpg,.png,application/pdf,image/jpeg,image/png"
                            onChange={(event) =>
                              setCompletionFile(event.target.files?.[0] || null)
                            }
                            className="text-sm text-ink"
                          />
                        </label>
                      </>
                    )}
                    <button
                      type="submit"
                      disabled={
                        Boolean(acting) ||
                        (isPinRequest(request)
                          ? !completionSerial.trim() || !completionPin.trim()
                          : !completionNote.trim())
                      }
                      className={`${actionButtonClass} bg-emerald-600 text-white`}
                    >
                      {acting === "complete" ? "Completing..." : "Submit completion"}
                    </button>
                  </form>
                )}

                {fullInputs && (
                  <section aria-label="Full request inputs" className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
                    <h4 className="font-semibold text-ink">Full inputs</h4>
                    <dl className="mt-2 space-y-2 text-sm">
                      {Object.entries(fullInputs).map(([key, value]) => (
                        <div key={key}>
                          <dt className="text-xs text-muted">
                            {requestFormFieldLabels.get(key) || key}
                          </dt>
                          <dd className="break-all text-ink">{String(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}
              </>
            ) : null}
          </section>
        </div>
      )}

      {confirmationAction && request && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <form
            role="dialog"
            aria-modal="true"
            aria-label={confirmationAction === "cancel" ? "Mark failed and refund confirmation" : "Refund confirmation"}
            onSubmit={handleConfirmation}
            className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-2xl"
          >
            <h3 className="text-lg font-semibold text-ink">
              {confirmationAction === "cancel" ? "Mark failed and refund request?" : "Refund completed request?"}
            </h3>
            <p className="text-sm text-muted">
              Amount: <strong className="text-ink">{formatPrice(request.price)}</strong>
            </p>
            {confirmationAction === "cancel" && failureReasons.length > 0 && (
              <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                Preset failure reason
                <select
                  aria-label="Failure reason preset"
                  value={
                    failureReasons.includes(confirmationReason)
                      ? confirmationReason
                      : ""
                  }
                  onChange={(event) =>
                    setConfirmationReason(event.target.value)
                  }
                  className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
                >
                  <option value="">Choose a preset reason</option>
                  {failureReasons.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1 text-xs font-medium text-muted">
              {confirmationAction === "cancel" ? "Failure reason" : "Refund reason"}
              <textarea
                aria-label={confirmationAction === "cancel" ? "Failure reason" : "Refund reason"}
                required
                maxLength={500}
                value={confirmationReason}
                onChange={(event) => setConfirmationReason(event.target.value)}
                className="min-h-24 rounded-lg border border-line bg-app p-3 text-sm text-ink"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmationAction("")}
                disabled={Boolean(acting)}
                className={`${actionButtonClass} border border-line text-ink`}
              >
                Go back
              </button>
              <button
                type="submit"
                disabled={Boolean(acting) || !confirmationReason.trim()}
                className={`${actionButtonClass} bg-rose-600 text-white`}
              >
                {acting ? "Submitting..." : confirmationAction === "cancel" ? "Confirm mark failed & refund" : "Confirm refund"}
              </button>
            </div>
          </form>
        </div>
      )}

      {showInputWarning && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sensitive input access warning"
            className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-2xl"
          >
            <h3 className="text-lg font-semibold text-ink">View sensitive inputs?</h3>
            <p className="text-sm text-muted">
              The full input values will be decrypted, and this access is recorded in the audit log.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowInputWarning(false)}
                disabled={inputsLoading}
                className={`${actionButtonClass} border border-line text-ink`}
              >
                Go back
              </button>
              <button
                type="button"
                onClick={handleViewInputs}
                disabled={inputsLoading}
                className={`${actionButtonClass} bg-amber-600 text-white`}
              >
                {inputsLoading ? "Loading..." : "Confirm and view inputs"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
