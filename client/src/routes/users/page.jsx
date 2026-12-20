import { useState, useEffect, useCallback } from "react";
import { toast } from "react-toastify";
import { useAuth } from "@/contexts/AuthContext";
import { useApi } from "@/contexts/ApiContext";
import ConfirmModal from "@/components/ConfirmModal";
import {
  Plus,
  Edit,
  Ban,
  Check,
  Search,
  X,
  Loader2,
} from "lucide-react";

const ROLE_LABELS = {
  admin: "Admin",
  staff: "Staff",
  user: "User",
};

const EMPTY_FORM = {
  username: "",
  email: "",
  password: "",
  role: "staff",
};

const UsersPage = () => {
  const { currentUser } = useAuth();
  const { get, post } = useApi();

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [userToUpdateStatus, setUserToUpdateStatus] = useState(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      const data = await get("/admin/users?limit=100&role=staff");
      setUsers(
        Array.isArray(data?.users)
          ? data.users.map((user) => ({
              ...user,
              _id: user.id,
              username: user.name,
            }))
          : [],
      );
    } catch (error) {
      console.error("Error fetching staff:", error);
      toast.error("Failed to load staff");
    } finally {
      setLoading(false);
    }
  }, [get]);

  useEffect(() => {
    if (currentUser) fetchUsers();
  }, [currentUser, fetchUsers]);

  const filteredUsers = users.filter((user) => {
    const term = searchTerm.toLowerCase();
    return (
      (user.username || "").toLowerCase().includes(term) ||
      (user.email || "").toLowerCase().includes(term) ||
      (user.role || "").toLowerCase().includes(term)
    );
  });

  const openCreateModal = () => {
    setEditingUser(null);
    setFormData(EMPTY_FORM);
    setIsModalOpen(true);
  };

  const openEditModal = (user) => {
    setEditingUser(user);
    setFormData({
      username: user.username || "",
      email: user.email || "",
      password: "",
      role: user.role || "staff",
    });
    setIsModalOpen(true);
  };

  const closeModal = (force = false) => {
    if (isSubmitting && !force) return;
    setIsModalOpen(false);
    setEditingUser(null);
    setFormData(EMPTY_FORM);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      if (editingUser) {
        const roleChanged = formData.role !== editingUser.role;
        const passwordChanged = Boolean(formData.password);

        if (roleChanged) {
          await post(`/admin/users/${editingUser._id}/role`, {
            role: formData.role,
          });
        }
        if (passwordChanged) {
          await post(`/admin/users/${editingUser._id}/password`, {
            password: formData.password,
          });
        }
        if (!roleChanged && !passwordChanged) {
          closeModal(true);
          return;
        }
        toast.success("Staff member updated successfully");
      } else {
        await post("/admin/users", {
          name: formData.username,
          email: formData.email,
          password: formData.password,
          role: "staff",
        });
        toast.success("Staff member added successfully");
      }
      closeModal(true);
      fetchUsers();
    } catch (error) {
      console.error("Error saving staff member:", error);
      toast.error(error?.message || "Failed to save staff member");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async () => {
    if (!userToUpdateStatus) return;
    setIsUpdatingStatus(true);
    const status =
      userToUpdateStatus.status === "suspended" ? "active" : "suspended";
    try {
      await post(`/admin/users/${userToUpdateStatus._id}/status`, { status });
      toast.success(
        status === "suspended" ? "Staff member suspended" : "Staff member reactivated",
      );
      setUserToUpdateStatus(null);
      fetchUsers();
    } catch (error) {
      toast.error(error?.message || "Failed to update staff status");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  return (
    <div className="flex flex-col gap-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="title">Team Management</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage staff accounts and access.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus size={18} />
          Add Staff
        </button>
      </div>

      <div className="card">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search staff..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50"
          />
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Loading staff...
          </p>
        ) : filteredUsers.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            No staff members found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700">
                <tr>
                  <th className="px-3 py-3">Username</th>
                  <th className="px-3 py-3">Email</th>
                  <th className="px-3 py-3">Role</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {filteredUsers.map((user) => (
                  <tr key={user._id}>
                    <td className="px-3 py-3 font-medium text-slate-900 dark:text-slate-50">
                      {user.username}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {user.email}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {ROLE_LABELS[user.role] || user.role || "Staff"}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {user.status || "active"}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(user)}
                          className="rounded p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800"
                          aria-label={`Edit ${user.username}`}
                        >
                          <Edit size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserToUpdateStatus(user)}
                          className="rounded p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
                          aria-label={`${user.status === "suspended" ? "Reactivate" : "Suspend"} ${user.username}`}
                        >
                          {user.status === "suspended" ? (
                            <Check size={16} />
                          ) : (
                            <Ban size={16} />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
                {editingUser ? "Edit Staff Member" : "Add Staff Member"}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                disabled={isSubmitting}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
                aria-label="Close"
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
                  name="username"
                  value={formData.username}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      username: e.target.value,
                    }))
                  }
                  required
                  disabled={Boolean(editingUser)}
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
                  value={formData.email}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, email: e.target.value }))
                  }
                  required
                  disabled={Boolean(editingUser)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Password {editingUser && "(leave blank to keep current)"}
                </label>
                <input
                  type="password"
                  name="password"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      password: e.target.value,
                    }))
                  }
                  required={!editingUser}
                  minLength={8}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                />
              </div>
              {editingUser && (
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Account role
                  </label>
                  <select
                    name="role"
                    value={formData.role}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        role: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50"
                  >
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                    <option value="user">User</option>
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={isSubmitting}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSubmitting && <Loader2 size={16} className="animate-spin" />}
                  {editingUser ? "Save Changes" : "Add Staff"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(userToUpdateStatus)}
        title={
          userToUpdateStatus?.status === "suspended"
            ? "Reactivate staff member?"
            : "Suspend staff member?"
        }
        message={
          userToUpdateStatus
            ? `${userToUpdateStatus.status === "suspended" ? "Restore" : "Suspend"} ${userToUpdateStatus.username}'s account access?`
            : ""
        }
        confirmLabel={
          userToUpdateStatus?.status === "suspended" ? "Reactivate" : "Suspend"
        }
        loading={isUpdatingStatus}
        onConfirm={handleStatusChange}
        onCancel={() => {
          if (!isUpdatingStatus) setUserToUpdateStatus(null);
        }}
      />
    </div>
  );
};

export default UsersPage;
