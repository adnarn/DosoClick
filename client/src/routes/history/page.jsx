import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, History as HistoryIcon, Loader2 } from "lucide-react";

import { useApi } from "@/contexts/ApiContext";
import { formatNaira } from "@/utils/formatNaira";

const HistoryPage = () => {
  const { get, mockMode, apiConfigured } = useApi();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    if (!mockMode && !apiConfigured) {
      setLoading(false);
      return undefined;
    }

    const loadHistory = async () => {
      try {
        const data = await get("/service-history");
        if (!cancelled) {
          setEntries(Array.isArray(data) ? data : data?.entries || []);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError?.message || "Failed to load service history.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadHistory();

    return () => {
      cancelled = true;
    };
  }, [apiConfigured, get, mockMode]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
          Account
        </span>
        <h1 className="title">History</h1>
        <p className="text-sm text-muted">
          Service requests completed from this workspace.
        </p>
      </div>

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
            {entries.map((entry) => (
              <li
                key={entry._id || entry.reference}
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
                    {entry.inputs &&
                      Object.keys(entry.inputs).length > 0 && (
                        <p className="mt-1 truncate text-xs text-muted">
                          {Object.entries(entry.inputs)
                            .map(([key, value]) => `${key}: ${value}`)
                            .join(" · ")}
                        </p>
                      )}
                  </div>
                </div>

                <div className="text-right">
                  <p className="text-sm font-semibold text-ink">
                    {formatNaira(entry.amount)}
                  </p>
                  <p className="mt-0.5 text-xs capitalize text-muted">
                    {String(entry.status || "completed").replace(/_/g, " ")}
                    {entry.mock ? " · mock" : ""}
                  </p>
                  {entry.reference && (
                    <p className="mt-0.5 break-all text-[11px] text-muted">
                      {entry.reference}
                    </p>
                  )}
                </div>
              </li>
            ))}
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
