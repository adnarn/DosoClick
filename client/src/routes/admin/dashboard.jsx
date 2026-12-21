import { useState, useEffect, useCallback } from "react";
import { NavLink, Outlet, useOutletContext } from "react-router-dom";
import { useApi } from "@/contexts/ApiContext";
import { toast } from "react-toastify";
import { User, Shield, Wallet, List, Clock, FileText, Search, RefreshCw } from "lucide-react";
import { cn } from "@/utils/cn";

const ADMIN_SECTIONS = [
  { to: "/admin", label: "Overview", end: true },
  { to: "/admin/requests", label: "Requests" },
  { to: "/admin/users", label: "Users" },
  { to: "/admin/staff", label: "Staff" },
  { to: "/admin/wallet", label: "Wallet & Refunds" },
  { to: "/admin/services", label: "Services & Prices" },
  { to: "/admin/audit", label: "Audit Log" },
];

export default function AdminDashboardPage() {
  const { get, post, mockMode, apiConfigured } = useApi();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [users, setUsers] = useState([]);
  const [services, setServices] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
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
      const [usersRes, servicesRes, auditRes, queueStatsRes] = await Promise.all([
        get("/admin/users?limit=50"),
        get("/services"),
        get("/audit-logs?limit=50"),
        get("/staff/queue/stats"),
      ]);

      setUsers(Array.isArray(usersRes) ? usersRes : usersRes?.users || []);
      setServices(Array.isArray(servicesRes) ? servicesRes : servicesRes?.services || []);
      setAuditLogs(Array.isArray(auditRes) ? auditRes : auditRes?.logs || []);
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

  const handleServiceUpdate = async (serviceId, price, enabled) => {
    try {
      await post(`/admin/services/${serviceId}`, { price, enabled }, { auth: true });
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
            queueStats,
            handleSuspend,
            handleRoleChange,
            handleServiceUpdate,
            handleWalletAdjust,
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

export const AdminRequestsPage = () => {
  const { handleRefund } = useOutletContext();
  return <RequestsSection onRefund={handleRefund} />;
};

export const AdminUsersPage = () => {
  const { users, handleSuspend, handleRoleChange, handleWalletAdjust } =
    useOutletContext();
  return (
    <UsersSection
      users={users}
      onSuspend={handleSuspend}
      onRoleChange={handleRoleChange}
      onWalletAdjust={handleWalletAdjust}
    />
  );
};

export const AdminStaffPage = () => {
  const { users, handleSuspend, handleRoleChange } = useOutletContext();
  return (
    <StaffSection
      users={users}
      onSuspend={handleSuspend}
      onRoleChange={handleRoleChange}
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
  const { auditLogs } = useOutletContext();
  return <AuditSection logs={auditLogs} />;
};

const UsersSection = ({ users, onSuspend, onRoleChange, onWalletAdjust }) => (
  <section className="rounded-xl border border-line bg-surface">
    <div className="border-b border-line bg-surface-2 px-4 py-3">
      <h2 className="font-semibold text-ink">Users</h2>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-sm divide-y divide-line">
        <thead>
          <tr>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Name</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Email</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Role</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Status</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Actions</th>
          </tr>
        </thead>
        <tbody>
          {(users || []).map((user) => (
            <tr key={user.id} className="hover:bg-surface-2 transition-colors">
              <td className="px-4 py-3">
                <div className="font-medium text-ink">{user.name}</div>
                <div className="text-xs text-muted">{user.id.slice(0, 8)}…</div>
              </td>
              <td className="px-4 py-3 text-muted">{user.email}</td>
              <td className="px-4 py-3">
                <span className="text-xs font-medium capitalize">{user.role}</span>
              </td>
              <td className="px-4 py-3">
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium",
                    user.status === "suspended"
                      ? "bg-rose-500/10 text-rose-500"
                      : "bg-emerald-500/10 text-emerald-500",
                  )}
                >
                  {user.status}
                </span>
              </td>
              <td className="px-4 py-3">
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => onSuspend(user.id, user.status === "suspended" ? "active" : "suspended")}
                    className="h-8 px-3 rounded-lg text-xs font-medium border border-line bg-surface text-ink hover:bg-surface-2"
                  >
                    {user.status === "suspended" ? "Reactivate" : "Suspend"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextRole = user.role === "admin" ? "staff" : user.role === "staff" ? "user" : "admin";
                      onRoleChange(user.id, nextRole);
                    }}
                    className="h-8 px-3 rounded-lg text-xs font-medium border border-line bg-surface text-ink hover:bg-surface-2"
                  >
                    {user.role}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);

const StaffSection = ({ users, onSuspend, onRoleChange }) => (
  <section className="rounded-xl border border-line bg-surface">
    <div className="border-b border-line bg-surface-2 px-4 py-3">
      <h2 className="font-semibold text-ink">Staff &amp; Access</h2>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-sm divide-y divide-line">
        <thead>
          <tr>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Name</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Email</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Role</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Status</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted uppercase">Actions</th>
          </tr>
        </thead>
        <tbody>
          {(users || [])
            .filter((u) => u.role === "staff" || u.role === "admin")
            .map((user) => (
              <tr key={user.id} className="hover:bg-surface-2 transition-colors">
                <td className="px-4 py-3 font-medium text-ink">{user.name}</td>
                <td className="px-4 py-3 text-muted">{user.email}</td>
                <td className="px-4 py-3">
                  <span className="text-xs font-medium capitalize">{user.role}</span>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium",
                      user.status === "suspended"
                        ? "bg-rose-500/10 text-rose-500"
                        : "bg-emerald-500/10 text-emerald-500",
                    )}
                  >
                    {user.status}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => onSuspend(user.id, user.status === "suspended" ? "active" : "suspended")}
                    className="h-8 px-3 rounded-lg text-xs font-medium border border-line bg-surface text-ink hover:bg-surface-2"
                  >
                    {user.status === "suspended" ? "Reactivate" : "Suspend"}
                  </button>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  </section>
);

const ServiceRow = ({ service, onUpdate }) => {
  const [priceInput, setPriceInput] = useState(service.price?.toString() || "");
  const [enabled, setEnabled] = useState(Boolean(service.enabled));
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onUpdate(service.id, Number(priceInput) || 0, enabled);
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

const RequestsSection = ({ onRefund }) => (
  <section className="rounded-xl border border-line bg-surface">
    <div className="border-b border-line bg-surface-2 px-4 py-3">
      <h2 className="font-semibold text-ink">Service Requests</h2>
    </div>
    <div className="p-4 text-sm text-muted">
      Service requests are managed in the staff queue. Use the refund action
      here to refund any request.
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

const handleRefund = () => {
  toast.info("Refunds are handled from the service request detail view.");
};
