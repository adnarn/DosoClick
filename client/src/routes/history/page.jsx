import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  History as HistoryIcon,
  Loader2,
  RefreshCw,
} from "lucide-react";

import { useApi } from "@/contexts/ApiContext";
import { cn } from "@/utils/cn";
import { formatNaira } from "@/utils/formatNaira";

const statusClasses = {
  completed: "bg-emerald-500/10 text-emerald-500",
  refunded: "bg-amber-500/10 text-amber-500",
  pending: "bg-amber-500/10 text-amber-500",
  failed: "bg-rose-500/10 text-rose-500",
};

const HistoryPage = () => {
  const { get, mockMode, apiConfigured } = useApi();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadHistory = useCallback(
    async ({ silent = false } = {}) => {
      if (!mockMode && !apiConfigured) {
        setError(
          "API is not configured. Set VITE_API_URL in client/.env to load service history.",
        );
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");

      try {
        const data = await get("/services/history");
        setEntries(Array.isArray(data) ? data : data?.entries || []);
      } catch (loadError) {
        setError(loadError?.message || "Failed to load service history.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiConfigured, get, mockMode],
  );

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            Account
          </span>
          <h1 className="title">History</h1>
          <p className="text-sm text-muted">
            Service requests recorded by the server. Sensitive identifiers are
            masked.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadHistory({ silent: true })}
          disabled={loading || refreshing}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            className={cn("size-4", refreshing && "animate-spin")}
          />
          Refresh
        </button>
      </div>

      {mockMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          Mock mode is on. History entries below are demo data only.
        </div>
      )}

      <section className="rounded-2xl border border-line bg-surface">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" />
            Loading history...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="p-8 text-center text-sm text-rose-400"
          >
            {error}
          </div>
        ) : entries.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">
            No service history yet.
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {entries.map((entry) => {
              const masked = entry.maskedInputs || {};
              const maskedPairs = Object.entries(masked);
              const status = String(entry.status || "completed").toLowerCase();
              const quantity = Number(entry.quantity) || 1;

              return (
                <li
                  key={entry.id || entry.reference}
                  className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid size-10 flex-shrink-0 place-items-center rounded-xl bg-surface-2 text-muted">
                      <HistoryIcon size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">
                        {entry.serviceName || "Service request"}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {entry.category ? `${entry.category} · ` : ""}
                        {entry.createdAt
                          ? new Date(entry.createdAt).toLocaleString()
                          : ""}
                      </p>
                      {maskedPairs.length > 0 && (
                        <p className="mt-1 truncate text-xs text-muted">
                          {maskedPairs
                            .map(([key, value]) => `${key}: ${value}`)
                            .join(" · ")}
                        </p>
                      )}
                      {entry.refundReference && (
                        <p className="mt-1 text-[11px] text-amber-400">
                          Refund ref: {entry.refundReference}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums text-ink">
                      {formatNaira(entry.amount)}
                    </p>
                    {quantity > 1 && (
                      <p className="mt-0.5 text-[11px] text-muted">
                        {quantity} PINs
                      </p>
                    )}
                    <span
                      className={cn(
                        "mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium capitalize",
                        statusClasses[status] || "bg-surface-2 text-muted",
                      )}
                    >
                      {status.replace(/_/g, " ")}
                      {entry.mock ? " · mock" : ""}
                    </span>
                    {entry.reference && (
                      <p className="mt-0.5 break-all text-[11px] text-muted">
                        {entry.reference}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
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
};

export default HistoryPage;
