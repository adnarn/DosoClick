import { useState, useEffect, useCallback } from "react";
import { FiSearch } from "react-icons/fi";
import { toast } from "react-toastify";
import LoadingSpinner from "@/components/LoadingSpinner";
import { useApi } from "@/contexts/ApiContext";

const ManagersListPage = () => {
  const { get, loading: apiLoading } = useApi();
  const [managers, setManagers] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");

  const fetchManagers = useCallback(async () => {
    try {
      const data = await get("/users/get-managers");
      setManagers(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Error fetching managers:", error);
      toast.error(error?.message || "Failed to load managers");
    }
  }, [get]);

  useEffect(() => {
    fetchManagers();
  }, [fetchManagers]);

  const filteredManagers = managers.filter((manager) => {
    const term = searchTerm.toLowerCase();
    return (
      (manager.username || manager.name || "").toLowerCase().includes(term) ||
      (manager.email || "").toLowerCase().includes(term) ||
      (manager.phone || "").toLowerCase().includes(term)
    );
  });

  const formatDate = (dateString) =>
    dateString ? new Date(dateString).toLocaleDateString() : "—";

  if (apiLoading && managers.length === 0) {
    return <LoadingSpinner message="Loading managers..." />;
  }

  return (
    <div className="flex flex-col gap-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="title">Managers</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            View manager accounts in one place.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <FiSearch className="pointer-events-none absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search managers..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50"
          />
        </div>
      </div>

      <div className="card">
        {filteredManagers.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            No managers found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700">
                <tr>
                  <th className="px-3 py-3">Manager</th>
                  <th className="px-3 py-3">Email</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {filteredManagers.map((manager) => (
                  <tr key={manager._id}>
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-50">
                        {manager.name || manager.username}
                      </div>
                      <div className="text-xs text-slate-500">
                        @{manager.username}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {manager.email}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {manager.phone || "—"}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {formatDate(manager.createdAt)}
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

export default ManagersListPage;
