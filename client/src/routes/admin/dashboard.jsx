import { useState, useEffect, useCallback } from "react";
import { NavLink, Outlet, useOutletContext } from "react-router-dom";
import { useApi } from "@/contexts/ApiContext";
import { toast } from "react-toastify";
import { RefreshCw } from "lucide-react";
import { cn } from "@/utils/cn";
import ManagedUsersSection from "@/components/ManagedUsersSection";

export { default as AdminRequestsPage } from "./requests";
export { default as AdminFormsPage } from "./forms";
export { default as AdminBulkJobsPage } from "./bulkJobs";
export { default as AdminPinStockPage } from "./pinStock";

const ADMIN_SECTIONS = [
  { to: "/admin", label: "Overview", end: true },
  { to: "/admin/requests", label: "Requests" },
  { to: "/admin/bulk-jobs", label: "Bulk Jobs" },
  { to: "/admin/pin-stock", label: "PIN Stock" },
  { to: "/admin/forms", label: "Forms" },
  { to: "/admin/users", label: "Users" },
  { to: "/admin/staff", label: "Staff" },
  { to: "/admin/wallet", label: "Wallet & Refunds" },
  { to: "/admin/services", label: "Services & Prices" },
  { to: "/admin/audit", label: "Audit Log" },
];

export default function AdminDashboardPage() {
  const { get, post, patch, del, mockMode, apiConfigured } = useApi();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [users, setUsers] = useState([]);
  const [services, setServices] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [webhookEvents, setWebhookEvents] = useState([]);
  const [queueStats, setQueueStats] = useState({
    pending: 0,
    processing: 0,
    completed: 0,
    rejected: 0,
    pendingTooLong: 0,
  });

  const loadAdminData = useCallback(async () => {
    if (!mockMode && !apiConfigured) {
      setError("API is not configured.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [
        usersRes,
        servicesRes,
        auditRes,
        webhookEventsRes,
        queueStatsRes,
      ] = await Promise.all([
        get("/admin/users?limit=50"),
        get("/services"),
        get("/audit-logs?limit=50"),
        get("/admin/webhook-events?limit=50"),
        get("/staff/queue/stats"),
      ]);

      setUsers(Array.isArray(usersRes) ? usersRes : usersRes?.users || []);
      setServices(Array.isArray(servicesRes) ? servicesRes : servicesRes?.services || []);
      setAuditLogs(Array.isArray(auditRes) ? auditRes : auditRes?.logs || []);
      setWebhookEvents(
        Array.isArray(webhookEventsRes)
          ? webhookEventsRes
          : webhookEventsRes?.events || [],
      );
      setQueueStats(queueStatsRes?.stats || {
        pending: 0,
        processing: 0,
        completed: 0,
        rejected: 0,
        pendingTooLong: 0,
      });
    } catch (err) {
      setError(err?.message || "Failed to load admin data.");
      toast.error(err?.message || "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  }, [apiConfigured, get, mockMode]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleSuspend = async (userId, status) => {
    try {
      await post(`/admin/users/${userId}/status`, { status }, { auth: true });
      toast.success(`User ${status}.`);
      loadAdminData();
    } catch (err) {
      toast.error(err?.message || `Failed to ${status} user.`);
    }
  };

  const handleRoleChange = async (userId, role) => {
    try {
      await post(`/admin/users/${userId}/role`, { role }, { auth: true });
      toast.success(`Role changed to ${role}.`);
      loadAdminData();
    } catch (err) {
      toast.error(err?.message || "Failed to change role.");
    }
  };

  const handleUpdateUser = async (userId, updates) => {
    try {
      await patch(`/admin/users/${userId}`, updates, { auth: true });
      toast.success("User updated.");
      await loadAdminData();
      return true;
    } catch (err) {
      toast.error(err?.message || "Failed to update user.");
      return false;
    }
  };

  const handlePasswordReset = async (userId, password) => {
    try {
      await post(`/admin/users/${userId}/password`, { password }, { auth: true });
      toast.success("Password updated.");
      return true;
    } catch (err) {
      toast.error(err?.message || "Failed to update password.");
      return false;
    }
  };

  const handleDeleteUser = async (userId) => {
    try {
      await del(`/admin/users/${userId}`, { auth: true });
      toast.success("User deleted.");
      await loadAdminData();
      return true;
    } catch (err) {
      toast.error(err?.message || "Failed to delete user.");
      return false;
    }
  };

  const handleServiceUpdate = async (serviceId, price, enabled, slipFee) => {
    try {
      const payload = { price, enabled };
      if (slipFee !== undefined) payload.slipFee = slipFee;
      await post(`/admin/services/${serviceId}`, payload, { auth: true });
      toast.success("Service updated.");
      loadAdminData();
    } catch (err) {
      toast.error(err?.message || "Failed to update service.");
    }
  };

  const handleWalletAdjust = async (userId, amount, type, reason) => {
    try {
      await post(`/admin/users/${userId}/wallet`, { amount, type, reason }, { auth: true });
      toast.success(`Wallet ${type}ed.`);
      loadAdminData();
    } catch (err) {
      toast.error(err?.message || "Failed to adjust wallet.");
    }
  };

  const handleSyncPayments = async (userId) => {
    try {
      const result = await post(
        `/admin/users/${userId}/sync-payments`,
        {},
        { auth: true },
      );
      toast.success(
        `Payment sync complete: ${result.credited || 0} credited, ${result.alreadyCredited || 0} already credited, ${result.ignored || 0} ignored.`,
      );
      await loadAdminData();
      return true;
    } catch (err) {
      toast.error(err?.message || "Payment sync unavailable.");
      return false;
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            Admin panel
          </span>
          <h1 className="title">Administration</h1>
          <p className="text-sm text-muted">
            Manage users, staff, services, prices, and wallet adjustments.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAdminData}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            Refresh
          </button>
        </div>
      </div>

      {mockMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          Mock mode is on. Admin data is demo data only.
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          {error}
        </div>
      )}

      <nav
        aria-label="Admin sections"
        className="flex gap-1 overflow-x-auto pb-2"
      >
        {ADMIN_SECTIONS.map((section) => (
          <NavLink
            key={section.to}
            to={section.to}
            end={section.end}
            className={({ isActive }) =>
              cn(
                "whitespace-nowrap px-4 py-2 rounded-lg text-sm font-medium transition-colors",
                isActive
                  ? "bg-accent text-white shadow-lg shadow-accent/20"
                  : "border-line bg-surface text-muted hover:bg-surface-2 hover:text-ink",
              )
            }
          >
            {section.label}
          </NavLink>
        ))}
      </nav>

      <div className="flex-1 overflow-y-auto">
        <Outlet
          context={{
            users,
            services,
            auditLogs,
            webhookEvents,
            queueStats,
            handleSuspend,
            handleRoleChange,
            handleUpdateUser,
            handlePasswordReset,
            handleDeleteUser,
            handleServiceUpdate,
            handleWalletAdjust,
            handleSyncPayments,
            loading,
          }}
        />
      </div>
    </div>
  );
}

export const AdminOverviewPage = () => {
  const { queueStats, users, services } = useOutletContext();
  const cards = [
    ["Pending requests", queueStats.pending],
    ["Processing requests", queueStats.processing],
    ["Completed requests", queueStats.completed],
    ["Rejected requests", queueStats.rejected],
    ["Users", users.length],
    ["Services", services.length],
  ];

  return (
    <section aria-label="Admin overview" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {cards.map(([label, count]) => (
        <div key={label} className="rounded-xl border border-line bg-surface p-4">
          <div className="text-xs text-muted">{label}</div>
          <div className="mt-1 text-xl font-semibold text-ink">{count}</div>
        </div>
      ))}
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4">
        <div className="text-xs text-rose-400">Pending too long</div>
        <div className="mt-1 text-xl font-semibold text-rose-400">
          {queueStats.pendingTooLong}
        </div>
      </div>
    </section>
  );
};

export const AdminUsersPage = () => {
  const {
    users,
    handleSuspend,
    handleUpdateUser,
    handlePasswordReset,
    handleDeleteUser,
    handleSyncPayments,
  } = useOutletContext();
  return (
    <ManagedUsersSection
      title="Users"
      users={users}
      onSuspend={handleSuspend}
      onUpdate={handleUpdateUser}
      onPasswordReset={handlePasswordReset}
      onDelete={handleDeleteUser}
      onSyncPayments={handleSyncPayments}
    />
  );
};

export const AdminStaffPage = () => {
  const {
    users,
    handleSuspend,
    handleUpdateUser,
    handlePasswordReset,
    handleDeleteUser,
  } = useOutletContext();
  const staffUsers = (users || []).filter(
    (user) => user.role === "staff" || user.role === "admin",
  );
  return (
    <ManagedUsersSection
      title="Staff & Access"
      users={staffUsers}
      onSuspend={handleSuspend}
      onUpdate={handleUpdateUser}
      onPasswordReset={handlePasswordReset}
      onDelete={handleDeleteUser}
    />
  );
};

export const AdminWalletPage = () => (
  <section className="rounded-xl border border-line bg-surface p-4">
    <h2 className="font-semibold text-ink">Wallet &amp; Refunds</h2>
    <p className="mt-2 text-sm text-muted">
      Wallet and refund management tools will be available here.
    </p>
  </section>
);
export const AdminServicesPage = () => {
  const { services, handleServiceUpdate } = useOutletContext();
  return <ServicesSection services={services} onUpdate={handleServiceUpdate} />;
};

export const AdminAuditPage = () => {
  const { auditLogs, webhookEvents } = useOutletContext();
  return (
    <div className="flex flex-col gap-5">
      <AuditSection logs={auditLogs} />
      <WebhookReviewSection events={webhookEvents} />
    </div>
  );
};

const ServiceRow = ({ service, onUpdate }) => {
  const [priceInput, setPriceInput] = useState(service.price?.toString() || "");
  const [enabled, setEnabled] = useState(Boolean(service.enabled));
  const [slipFeeInput, setSlipFeeInput] = useState(
    service.bulk?.slipFee !== undefined ? String(service.bulk.slipFee) : "0",
  );
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onUpdate(
        service.id,
        Number(priceInput) || 0,
        enabled,
        service.bulk ? Number(slipFeeInput) || 0 : undefined,
      );
      toast.success("Service updated.");
    } catch {
      // error already shown by parent
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr key={service.id} className="hover:bg-surface-2 transition-colors">
      <td className="px-4 py-3 font-medium text-ink">{service.name}</td>
      <td className="px-4 py-3 text-muted capitalize">{service.category}</td>
      <td className="px-4 py-3">
        <input
          type="number"
          value={priceInput}
          onChange={(e) => setPriceInput(e.target.value)}
          className="w-24 h-8 rounded-lg border border-line bg-surface px-2 text-sm text-ink"
        />
      </td>
      <td className="px-4 py-3">
        {service.bulk ? (
          <input
            aria-label={`Slip fee for ${service.name}`}
            type="number"
            min="0"
            step="50"
            value={slipFeeInput}
            onChange={(e) => setSlipFeeInput(e.target.value)}
            className="w-24 h-8 rounded-lg border border-line bg-surface px-2 text-sm text-ink"
          />
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
      <td className="px-4 py-3">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:text-blue-500"
        />
      </td>
      <td className="px-4 py-3">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="h-8 px-3 rounded-lg text-xs font-medium bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </td>
    </tr>
  );
};

const ServicesSection = ({ services, onUpdate }) => (
  <section className="rounded-xl border border-line bg-surface">
    <div className="border-b border-line bg-surface-2 px-4 py-3">
      <h2 className="font-semibold text-ink">Services &amp; Prices</h2>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-sm divide-y divide-line">
        <thead>
          <tr>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Service</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Category</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Price (NGN)</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Slip fee (NGN)</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Enabled</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Actions</th>
          </tr>
        </thead>
        <tbody>
          {(services || [])
            .filter((s) => s.category !== "account")
            .map((service) => (
              <ServiceRow key={service.id} service={service} onUpdate={onUpdate} />
            ))}
        </tbody>
      </table>
    </div>
  </section>
);

const AuditSection = ({ logs }) => (
  <section className="rounded-xl border border-line bg-surface">
    <div className="border-b border-line bg-surface-2 px-4 py-3">
      <h2 className="font-semibold text-ink">Audit Log</h2>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-sm divide-y divide-line">
        <thead>
          <tr>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Action</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Actor</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Resource</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Time</th>
          </tr>
        </thead>
        <tbody>
          {(logs || []).slice(0, 20).map((log) => (
            <tr key={log.id || log._id} className="hover:bg-surface-2 transition-colors">
              <td className="px-4 py-3 font-medium text-ink">{log.action}</td>
              <td className="px-4 py-3 text-muted">{log.actorId?.slice(0, 8) || "system"}</td>
              <td className="px-4 py-3 text-muted">{log.resourceType || "—"}</td>
              <td className="px-4 py-3 text-muted">
                {log.createdAt ? new Date(log.createdAt).toLocaleString() : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);

const WebhookReviewSection = ({ events }) => (
  <section className="rounded-xl border border-line bg-surface">
    <div className="border-b border-line bg-surface-2 px-4 py-3">
      <h2 className="font-semibold text-ink">Webhook events flagged for review</h2>
    </div>
    {!events?.length ? (
      <p className="px-4 py-6 text-sm text-muted">
        No webhook events need review.
      </p>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-sm divide-y divide-line">
          <thead>
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted">
                Reason
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted">
                Transaction reference
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted">
                Account reference
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted">
                Source
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted">
                Time
              </th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td className="px-4 py-3 font-medium text-ink">
                  {event.metadata?.reason || "Review required"}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-muted">
                  {event.metadata?.transactionReference || "—"}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-muted">
                  {event.metadata?.accountReference || "—"}
                </td>
                <td className="px-4 py-3 text-muted">
                  {event.metadata?.source || "webhook"}
                </td>
                <td className="px-4 py-3 text-muted">
                  {event.createdAt
                    ? new Date(event.createdAt).toLocaleString()
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
);
