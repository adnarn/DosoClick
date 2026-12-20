import { useState, useEffect, useCallback } from "react";
import { useApi } from "@/contexts/ApiContext";
import { toast } from "react-toastify";
import { Copy, CheckCircle, Clock, Eye, EyeOff } from "lucide-react";

const SavedPasswordsPage = () => {
  const { get, put } = useApi();
  const [passwords, setPasswords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPasswords, setShowPasswords] = useState({});
  const [copiedId, setCopiedId] = useState(null);
  const [copyingId, setCopyingId] = useState(null);
  const [markingSentId, setMarkingSentId] = useState(null);

  const fetchSavedPasswords = useCallback(async () => {
    try {
      const data = await get("/superadmin/passwords");
      setPasswords(data.passwords || []);
    } catch (error) {
      console.error("Error fetching saved passwords:", error);
      toast.error("Failed to fetch saved passwords");
    } finally {
      setLoading(false);
    }
  }, [get]);

  useEffect(() => {
    fetchSavedPasswords();
  }, [fetchSavedPasswords]);

  const togglePasswordVisibility = (id) => {
    setShowPasswords((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const copyToClipboard = async (text, id) => {
    if (copyingId) return;
    setCopyingId(id);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success("Password copied to clipboard!");
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error("Failed to copy password");
    } finally {
      setCopyingId(null);
    }
  };

  const markAsSent = async (passwordId) => {
    if (markingSentId) return;
    setMarkingSentId(passwordId);
    try {
      await put(`/superadmin/passwords/${passwordId}/mark-sent`);
      toast.success("Password marked as sent!");
      fetchSavedPasswords();
    } catch (error) {
      console.error("Error marking password as sent:", error);
      toast.error("Failed to mark password as sent");
    } finally {
      setMarkingSentId(null);
    }
  };

  const formatDate = (dateString) =>
    dateString
      ? new Date(dateString).toLocaleDateString("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";

  const getStatusColor = (status) => {
    switch (status) {
      case "active":
        return "bg-yellow-100 text-yellow-800";
      case "sent":
        return "bg-green-100 text-green-800";
      case "expired":
        return "bg-red-100 text-red-800";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case "active":
        return <Clock className="w-4 h-4" />;
      case "sent":
        return <CheckCircle className="w-4 h-4" />;
      default:
        return null;
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="card">
        <div className="border-b border-slate-200 pb-4 dark:border-slate-700">
          <h1 className="title">Saved Manager Passwords</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            View and manage generated passwords for manual distribution to
            managers.
          </p>
        </div>

        {passwords.length === 0 ? (
          <div className="p-8 text-center">
            <div className="text-lg text-slate-400">No saved passwords</div>
            <p className="mt-2 text-sm text-slate-500">
              Passwords will appear here when you create new managers.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-700">
              <thead>
                <tr className="text-xs uppercase text-slate-500">
                  <th className="px-4 py-3">Manager</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Password</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {passwords.map((item) => (
                  <tr key={item._id}>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-50">
                      {item.username || item.managerId?.username || "Demo Manager"}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {item.email}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-900 dark:text-slate-50">
                          {showPasswords[item._id]
                            ? item.password
                            : "•".repeat(12)}
                        </span>
                        <button
                          type="button"
                          onClick={() => togglePasswordVisibility(item._id)}
                          className="text-slate-400 hover:text-slate-600"
                          aria-label="Toggle password visibility"
                        >
                          {showPasswords[item._id] ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(item.password, item._id)}
                          disabled={Boolean(copyingId)}
                          className="text-slate-400 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label="Copy password"
                        >
                          {copyingId === item._id ? (
                            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          ) : copiedId === item._id ? (
                            <CheckCircle className="h-4 w-4 text-green-500" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusColor(
                          item.status,
                        )}`}
                      >
                        {getStatusIcon(item.status)}
                        {item.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {formatDate(item.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      {item.status === "active" ? (
                        <button
                          type="button"
                          onClick={() => markAsSent(item._id)}
                          disabled={Boolean(markingSentId)}
                          className="text-blue-600 hover:text-blue-900 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {markingSentId === item._id
                            ? "Saving..."
                            : "Mark as Sent"}
                        </button>
                      ) : (
                        <span className="text-slate-400">
                          {item.status === "sent" ? "Already sent" : "Pending"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default SavedPasswordsPage;
