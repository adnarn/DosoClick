import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import PropTypes from "prop-types";

import { getServiceById } from "@/config/services";
import PinResultReveal from "@/components/PinResultReveal";
import { useApi } from "@/contexts/ApiContext";
import { cn } from "@/utils/cn";
import { formatNaira } from "@/utils/formatNaira";

const PAGE_SIZE = 10;
const REFRESH_INTERVAL_MS = 30_000;

const FILTERS = [
  { label: "All", value: "all" },
  { label: "Pending", value: "pending" },
  { label: "Completed", value: "completed" },
  { label: "Failed", value: "failed" },
];

const STATUS_STYLES = {
  pending: "bg-amber-500/10 text-amber-500",
  processing: "bg-sky-500/10 text-sky-500",
  completed: "bg-emerald-500/10 text-emerald-500",
  failed: "bg-rose-500/10 text-rose-500",
};

const getStatusLabel = (status) => {
  const value = String(status || "").toLowerCase();
  if (["rejected", "refunded", "failed"].includes(value)) return "Failed";
  if (value === "pending") return "Pending";
  if (value === "processing") return "Processing";
  if (value === "completed") return "Completed";
  return value ? value.replace(/_/g, " ") : "Unknown";
};

const getStatusStyle = (status) => {
  const value = String(status || "").toLowerCase();
  const style = ["rejected", "refunded", "failed"].includes(value)
    ? STATUS_STYLES.failed
    : STATUS_STYLES[value];
  return style || "bg-surface-2 text-muted";
};

const formatInputLabel = (value) =>
  value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/^./, (letter) => letter.toUpperCase());

const formatDateTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
};

const ServiceHistoryTable = ({ serviceId, refreshKey = 0 }) => {
  const { get } = useApi();
  const isPinService = getServiceById(serviceId)?.resultType === "pin";
  const [requests, setRequests] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let intervalId;
    let resumeRefreshTimeout;

    const isVisible = () => document.visibilityState !== "hidden";
    const startInterval = () => {
      if (intervalId || !isVisible()) return;
      intervalId = window.setInterval(
        () => setReloadVersion((version) => version + 1),
        REFRESH_INTERVAL_MS,
      );
    };
    const stopInterval = () => {
      if (!intervalId) return;
      window.clearInterval(intervalId);
      intervalId = undefined;
    };
    const scheduleResumeRefresh = () => {
      if (resumeRefreshTimeout) return;
      resumeRefreshTimeout = window.setTimeout(() => {
        resumeRefreshTimeout = undefined;
        setReloadVersion((version) => version + 1);
      }, 0);
    };
    const handleVisibilityChange = () => {
      if (isVisible()) {
        startInterval();
        scheduleResumeRefresh();
        return;
      }

      stopInterval();
      if (resumeRefreshTimeout) {
        window.clearTimeout(resumeRefreshTimeout);
        resumeRefreshTimeout = undefined;
      }
    };
    const handleFocus = () => {
      if (!isVisible()) return;
      startInterval();
      scheduleResumeRefresh();
    };

    startInterval();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);

    return () => {
      stopInterval();
      if (resumeRefreshTimeout) window.clearTimeout(resumeRefreshTimeout);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      page: String(page),
      limit: String(PAGE_SIZE),
    });
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (search) params.set("search", search);

    const loadRequests = async () => {
      setLoading(true);
      setError("");

      try {
        const data = await get(
          `/services/${encodeURIComponent(serviceId)}/requests?${params.toString()}`,
        );
        if (!active) return;
        setRequests(Array.isArray(data?.requests) ? data.requests : []);
        setPagination(
          data?.pagination || {
            page,
            limit: PAGE_SIZE,
            total: 0,
            totalPages: 0,
          },
        );
      } catch (loadError) {
        if (!active) return;
        setError(loadError?.message || "Failed to load service requests.");
      } finally {
        if (active) setLoading(false);
      }
    };

    loadRequests();
    return () => {
      active = false;
    };
  }, [get, page, refreshKey, reloadVersion, search, serviceId, statusFilter]);

  const handleSearch = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchText.trim());
  };

  const total = Number(pagination.total) || 0;
  const firstItem = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastItem = Math.min(page * PAGE_SIZE, total);

  return (
    <section
      aria-label="Service request history"
      className="overflow-hidden rounded-2xl border border-line bg-surface"
    >
      <div className="flex flex-col gap-4 border-b border-line p-4 sm:p-5">
        <form
          onSubmit={handleSearch}
          className="flex flex-col gap-2 sm:flex-row"
          role="search"
        >
          <label className="sr-only" htmlFor={`history-search-${serviceId}`}>
            Search by reference
          </label>
          <input
            id={`history-search-${serviceId}`}
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search by reference"
            className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-app px-3 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
          <button
            type="submit"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent/90"
          >
            <Search size={16} aria-hidden="true" />
            Search
          </button>
        </form>

        <div
          aria-label="Filter requests by status"
          className="flex flex-wrap gap-2"
        >
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={statusFilter === filter.value}
              onClick={() => {
                setPage(1);
                setStatusFilter(filter.value);
              }}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                statusFilter === filter.value
                  ? "border-accent bg-accent text-white"
                  : "border-line bg-surface text-muted hover:bg-surface-2 hover:text-ink",
              )}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div
          role="status"
          className="flex items-center justify-center gap-2 p-8 text-sm text-muted"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading service requests...
        </div>
      ) : error ? (
        <div className="p-8 text-center">
          <p role="alert" className="text-sm text-rose-400">
            {error}
          </p>
          <button
            type="button"
            onClick={() => setReloadVersion((version) => version + 1)}
            className="mt-3 rounded-lg border border-line px-3 py-1.5 text-sm text-ink hover:bg-surface-2"
          >
            Try again
          </button>
        </div>
      ) : requests.length === 0 ? (
        <p className="p-8 text-center text-sm text-muted">
          {search || statusFilter !== "all"
            ? "No requests match these filters."
            : "No service requests yet."}
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <caption className="sr-only">
                Service request history for {serviceId}
              </caption>
              <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3">S/N</th>
                  <th scope="col" className="px-4 py-3">Reference</th>
                  <th scope="col" className="px-4 py-3">Details</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Message</th>
                  <th scope="col" className="px-4 py-3">Date/Time</th>
                  <th scope="col" className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {requests.map((request, index) => {
                  const maskedInputs =
                    request.maskedInputs &&
                    typeof request.maskedInputs === "object"
                      ? Object.entries(request.maskedInputs)
                      : [];
                  const requestQuantity = Number(request.quantity) || 1;
                  return (
                    <tr key={`${request.reference || "request"}-${index}`}>
                      <td className="whitespace-nowrap px-4 py-4 text-muted">
                        {(page - 1) * PAGE_SIZE + index + 1}
                      </td>
                      <td className="max-w-48 break-all px-4 py-4 font-medium text-ink">
                        {request.reference || "—"}
                      </td>
                      <td className="max-w-64 px-4 py-4">
                        <p className="font-medium text-ink">
                          {request.serviceName || "Service request"}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          {maskedInputs.length > 0
                            ? maskedInputs
                                .map(
                                  ([key, value]) =>
                                    `${formatInputLabel(key)}: ${String(value)}`,
                                )
                                .join(" · ")
                            : "No input details"}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          {requestQuantity > 1
                            ? `${requestQuantity} PINs · ${formatNaira(request.price)}`
                            : formatNaira(request.price)}
                          {request.refundReference
                            ? ` · Refund: ${request.refundReference}`
                            : ""}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-1 text-xs font-medium",
                            getStatusStyle(request.status),
                          )}
                        >
                          {getStatusLabel(request.status)}
                        </span>
                      </td>
                      <td className="max-w-56 whitespace-normal px-4 py-4 text-muted">
                        {request.message || "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-muted">
                        {formatDateTime(request.createdAt)}
                      </td>
                      <td className="px-4 py-4 text-muted">
                        {isPinService &&
                        request.status === "completed" &&
                        request.hasResult &&
                        request.reference ? (
                          <PinResultReveal
                            requestId={request.reference}
                            quantity={requestQuantity}
                          />
                        ) : (
                          <span aria-label="No actions available">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-muted">
            <p>
              Showing {firstItem}–{lastItem} of {total}
            </p>
            <div className="flex items-center gap-2">
              <span>
                Page {page} of {pagination.totalPages || 1}
              </span>
              <button
                type="button"
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
                className="grid size-9 place-items-center rounded-lg border border-line text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next page"
                disabled={page >= (Number(pagination.totalPages) || 0)}
                onClick={() => setPage((current) => current + 1)}
                className="grid size-9 place-items-center rounded-lg border border-line text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
};

ServiceHistoryTable.propTypes = {
  serviceId: PropTypes.string.isRequired,
  refreshKey: PropTypes.number,
};

export default ServiceHistoryTable;
