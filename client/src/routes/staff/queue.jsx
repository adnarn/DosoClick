import { useState, useEffect, useCallback } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useApi } from "@/contexts/ApiContext";
import { toast } from "react-toastify";
import { User, Clock, CheckCircle, XCircle, RefreshCw, Search } from "lucide-react";
import { cn } from "@/utils/cn";

const STATUS_LABELS = {
  pending: "Pending",
  completed: "Completed",
  rejected: "Rejected",
};

const STATUS_CLASSES = {
  pending: "bg-amber-500/10 text-amber-500",
  completed: "bg-emerald-500/10 text-emerald-500",
  rejected: "bg-rose-500/10 text-rose-500",
};

export default function StaffQueuePage() {
  const { currentUser, logout } = useAuth();
  const { get, post, mockMode, apiConfigured } = useApi();
  const navigate = useNavigate();

  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("pending"); // pending | mine | completed

  const isStaff = currentUser?.role === "staff" || currentUser?.role === "admin";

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
        let url = "/staff/queue";
        const params = new URLSearchParams();
        if (tab === "mine") params.set("mine", "true");
        if (tab === "completed") params.set("status", "completed");
        const qs = params.toString();
        if (qs) url += `?${qs}`;

        const data = await get(url);
        const items = Array.isArray(data) ? data : data?.requests || [];
        setRequests(items);
      } catch (loadError) {
        setError(loadError?.message || "Failed to load queue.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiConfigured, get, mockMode, tab],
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

  const handleComplete = async (id) => {
    const title = window.prompt("Enter a completion title for this request:");
    if (!title) return;
    try {
      await post(
        `/staff/queue/${id}/complete`,
        { result: { title, message: "Manual fulfilment completed." } },
        { auth: true },
      );
      toast.success("Request completed.");
      loadQueue();
    } catch (err) {
      toast.error(err?.message || "Failed to complete request.");
    }
  };

  const handleReject = async (id) => {
    const reason = window.prompt("Enter a reason for rejection:");
    if (!reason) return;
    try {
      await post(`/staff/queue/${id}/reject`, { reason }, { auth: true });
      toast.success("Request rejected and refunded.");
      loadQueue();
    } catch (err) {
      toast.error(err?.message || "Failed to reject request.");
    }
  };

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

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab("pending")}
          className={cn(
            "flex-1 h-10 rounded-xl border px-3 text-sm font-medium transition-colors",
            tab === "pending"
              ? "border-accent bg-accent/10 text-accent"
              : "border-line text-muted hover:bg-surface-2",
          )}
        >
          Pending
        </button>
        <button
          type="button"
          onClick={() => setTab("mine")}
          className={cn(
            "flex-1 h-10 rounded-xl border px-3 text-sm font-medium transition-colors",
            tab === "mine"
              ? "border-accent bg-accent/10 text-accent"
              : "border-line text-muted hover:bg-surface-2",
          )}
        >
          Mine
        </button>
        <button
          type="button"
          onClick={() => setTab("completed")}
          className={cn(
            "flex-1 h-10 rounded-xl border px-3 text-sm font-medium transition-colors",
            tab === "completed"
              ? "border-accent bg-accent/10 text-accent"
              : "border-line text-muted hover:bg-surface-2",
          )}
        >
          Completed
        </button>
      </div>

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
                    <div className="font-medium text-ink">{req.serviceName}</div>
                    <div className="text-xs text-muted">{req.serviceId}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs text-muted">
                      {formatNaira(req.amount)} {req.currency}
                    </span>
                  </td>
                  <td className="px-4 py-3">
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
                    {req.status === "pending" && !req.claimedBy && isStaff ? (
                      <button
                        type="button"
                        onClick={() => handleClaim(req.id)}
                        disabled={loading}
                        className="h-8 px-3 rounded-lg text-xs font-medium bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-60"
                      >
                        Claim
                      </button>
                    ) : req.status === "pending" && req.claimedBy === currentUser?.id ? (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => handleComplete(req.id)}
                          disabled={loading}
                          className="h-8 px-3 rounded-lg text-xs font-medium bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-60"
                        >
                          Complete
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReject(req.id)}
                          disabled={loading}
                          className="h-8 px-3 rounded-lg text-xs font-medium bg-rose-500 text-white hover:bg-rose-600 disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 text-xs text-muted">
        Staff members can only see masked inputs. Claims are atomic — once a
        request is claimed, no other staff member can take it.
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
