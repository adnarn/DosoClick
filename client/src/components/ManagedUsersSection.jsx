import { useState } from "react";
import PropTypes from "prop-types";
import {
  Pencil,
  Trash2,
  X,
  Loader2,
  Search,
  RefreshCw,
} from "lucide-react";

import ConfirmModal from "@/components/ConfirmModal";
import { cn } from "@/utils/cn";

const emptyForm = {
  name: "",
  email: "",
  phone: "",
  role: "staff",
  status: "active",
  password: "",
};

const ManagedUsersSection = ({
  title,
  users = [],
  onSuspend,
  onUpdate,
  onPasswordReset,
  onDelete,
  onSyncPayments,
}) => {
  const [search, setSearch] = useState("");
  const [editingUser, setEditingUser] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [syncingUserId, setSyncingUserId] = useState(null);

  const filteredUsers = (users || []).filter((user) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [user.name, user.email, user.role, user.phone]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(term));
  });

  const openEdit = (user) => {
    setEditingUser(user);
    setForm({
      name: user.name || "",
      email: user.email || "",
      phone: user.phone || "",
      role: user.role || "user",
      status: user.status || "active",
      password: "",
    });
  };

  const closeEdit = () => {
    if (submitting) return;
    setEditingUser(null);
    setForm(emptyForm);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!editingUser) return;
    setSubmitting(true);
    try {
      const updates = {};
      if (form.name.trim() !== (editingUser.name || "")) {
        updates.name = form.name.trim();
      }
      if (form.email.trim() !== (editingUser.email || "")) {
        updates.email = form.email.trim();
      }
      if ((form.phone || "").trim() !== (editingUser.phone || "")) {
        updates.phone = form.phone.trim() || null;
      }
      if (form.role !== (editingUser.role || "user")) {
        updates.role = form.role;
      }
      if (form.status !== (editingUser.status || "active")) {
        updates.status = form.status;
      }

      if (Object.keys(updates).length > 0) {
        const updated = await onUpdate(editingUser.id, updates);
        if (updated === false) return;
      }
      if (form.password) {
        const updatedPassword = await onPasswordReset(
          editingUser.id,
          form.password,
        );
        if (updatedPassword === false) return;
      }

      setEditingUser(null);
      setForm(emptyForm);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const deleted = await onDelete(deleteTarget.id);
      if (deleted !== false) setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleSyncPayments = async (userId) => {
    setSyncingUserId(userId);
    try {
      await onSyncPayments(userId);
    } finally {
      setSyncingUserId(null);
    }
  };

  return (
    <section className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-2 px-4 py-3">
        <h2 className="font-semibold text-ink">{title}</h2>
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search users..."
            aria-label={`Search ${title}`}
            className="h-9 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm text-ink"
          />
        </div>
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
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted">
                  No users found.
                </td>
              </tr>
            ) : (
              filteredUsers.map((user) => (
                <tr key={user.id} className="hover:bg-surface-2 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">{user.name}</div>
                    <div className="text-xs text-muted">
                      {user.phone || user.id.slice(0, 8)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted">{user.email}</td>
                  <td className="px-4 py-3">
                    <span className="text-xs font-medium capitalize">{user.role}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium capitalize",
                        user.status === "suspended"
                          ? "bg-rose-500/10 text-rose-500"
                          : "bg-emerald-500/10 text-emerald-500",
                      )}
                    >
                      {user.status || "active"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(user)}
                        aria-label={`Edit ${user.name}`}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-2"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSuspend(
                            user.id,
                            user.status === "suspended" ? "active" : "suspended",
                          )
                        }
                        className="inline-flex h-8 items-center rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-2"
                      >
                        {user.status === "suspended" ? "Reactivate" : "Suspend"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(user)}
                        aria-label={`Delete ${user.name}`}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-500/30 px-3 text-xs font-medium text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                      {onSyncPayments && user.role === "user" && (
                        <button
                          type="button"
                          onClick={() => handleSyncPayments(user.id)}
                          disabled={syncingUserId === user.id}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-2 disabled:opacity-60"
                        >
                          <RefreshCw
                            className={cn(
                              "h-3.5 w-3.5",
                              syncingUserId === user.id && "animate-spin",
                            )}
                          />
                          {syncingUserId === user.id
                            ? "Syncing..."
                            : "Sync payments"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Edit ${editingUser.name}`}
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl dark:bg-slate-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
                Edit User
              </h3>
              <button
                type="button"
                onClick={closeEdit}
                disabled={submitting}
                aria-label="Close"
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Name
                </label>
                <input
                  type="text"
                  name="name"
                  value={form.name}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, name: event.target.value }))
                  }
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Email
                </label>
                <input
                  type="email"
                  name="email"
                  value={form.email}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, email: event.target.value }))
                  }
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Phone
                </label>
                <input
                  type="tel"
                  name="phone"
                  value={form.phone}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, phone: event.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Role
                  </label>
                  <select
                    name="role"
                    value={form.role}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, role: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                  >
                    <option value="user">User</option>
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Status
                  </label>
                  <select
                    name="status"
                    value={form.status}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, status: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  New password (leave blank to keep current)
                </label>
                <input
                  type="password"
                  name="password"
                  value={form.password}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, password: event.target.value }))
                  }
                  minLength={8}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeEdit}
                  disabled={submitting}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {submitting && <Loader2 size={16} className="animate-spin" />}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete user?"
        message={
          deleteTarget
            ? `Permanently delete ${deleteTarget.name} (${deleteTarget.email})? This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete"
        loadingLabel="Deleting..."
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </section>
  );
};

ManagedUsersSection.propTypes = {
  title: PropTypes.string.isRequired,
  users: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      name: PropTypes.string,
      email: PropTypes.string,
      phone: PropTypes.string,
      role: PropTypes.string,
      status: PropTypes.string,
    }),
  ),
  onSuspend: PropTypes.func.isRequired,
  onUpdate: PropTypes.func.isRequired,
  onPasswordReset: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onSyncPayments: PropTypes.func,
};

export default ManagedUsersSection;
