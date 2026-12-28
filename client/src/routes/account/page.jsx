import { useState, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useApi } from "@/contexts/ApiContext";
import { toast } from "react-toastify";
import { User, Lock, Mail, ShieldCheck } from "lucide-react";
import { cn } from "@/utils/cn";

export default function AccountPage() {
  const { currentUser, logout, mockMode } = useAuth();
  const { post, get, apiConfigured } = useApi();

  const [passwords, setPasswords] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [showPasswords, setShowPasswords] = useState({
    current: false,
    new: false,
    confirm: false,
  });
  const [changingPassword, setChangingPassword] = useState(false);
  const [error, setError] = useState(null);

  const handleChange = (field) => (e) => {
    setPasswords((prev) => ({ ...prev, [field]: e.target.value }));
    setError(null);
  };

  const toggleShowPassword = (field) => () => {
    setShowPasswords((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const handleChangePassword = useCallback(async (e) => {
    e.preventDefault();
    setError(null);

    if (
      !passwords.currentPassword ||
      !passwords.newPassword ||
      !passwords.confirmPassword
    ) {
      setError("All password fields are required.");
      return;
    }

    if (passwords.newPassword !== passwords.confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    if (passwords.newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }

    const commonPasswords = [
      "password",
      "12345678",
      "qwerty123",
      "admin",
      "letmein",
    ];
    if (commonPasswords.includes(passwords.newPassword.toLowerCase())) {
      setError("New password is too common.");
      return;
    }

    setChangingPassword(true);
    try {
      if (!mockMode && !apiConfigured) {
        setError("API is not configured.");
        return;
      }

      await post("/auth/change-password", {
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword,
      }, { auth: true });

      toast.success("Password changed successfully.");
      setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      setError(err?.message || "Failed to change password.");
      toast.error(err?.message || "Failed to change password.");
    } finally {
      setChangingPassword(false);
    }
  }, [passwords, mockMode, apiConfigured, post]);

  const displayRole = {
    admin: "Admin",
    staff: "Staff",
    user: "User",
  }[currentUser?.role] || currentUser?.role || "User";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="title">Account</h1>
        <p className="text-sm text-muted">
          Manage your profile and security settings.
        </p>
      </div>

      {mockMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          Mock mode is on. Account changes are simulated.
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Profile */}
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start gap-4 mb-6">
            <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <User size={24} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-ink">Profile</h2>
              <p className="mt-1 text-sm text-muted">
                View and manage your account details.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
                <User size={20} />
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Name
                </p>
                <p className="font-medium text-slate-900 dark:text-slate-50">
                  {currentUser?.name || "—"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
                <Mail size={20} />
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Email
                </p>
                <p className="font-medium text-slate-900 dark:text-slate-50">
                  {currentUser?.email || "—"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
                <ShieldCheck size={20} />
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Role
                </p>
                <p className="font-medium text-slate-900 dark:text-slate-50">
                  {displayRole}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
                <Lock size={20} />
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Status
                </p>
                <p className="font-medium text-slate-900 dark:text-slate-50">
                  {currentUser?.status || "active"}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={logout}
              className="w-full h-10 rounded-lg border border-rose-500/30 bg-rose-500/5 px-4 text-sm font-medium text-rose-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors"
            >
              Sign out
            </button>
          </div>
        </section>

        {/* Change password */}
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="flex items-start gap-4 mb-6">
            <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <Lock size={24} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-ink">Change password</h2>
              <p className="mt-1 text-sm text-muted">
                Update your account password.
              </p>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted block">
                Current password
              </label>
              <div className="relative">
                <input
                  type={showPasswords.current ? "text" : "password"}
                  name="currentPassword"
                  value={passwords.currentPassword}
                  onChange={handleChange("currentPassword")}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 pr-10 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={toggleShowPassword("current")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  aria-label={showPasswords.current ? "Hide password" : "Show password"}
                >
                  {showPasswords.current ? "🙈" : "👁"}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-muted block">
                New password
              </label>
              <div className="relative">
                <input
                  type={showPasswords.new ? "text" : "password"}
                  name="newPassword"
                  value={passwords.newPassword}
                  onChange={handleChange("newPassword")}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 pr-10 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none"
                  required
                  minLength={8}
                />
                <button
                  type="button"
                  onClick={toggleShowPassword("new")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  aria-label={showPasswords.new ? "Hide password" : "Show password"}
                >
                  {showPasswords.new ? "🙈" : "👁"}
                </button>
              </div>
              <p className="text-[10px] text-muted">
                At least 8 characters. Avoid common passwords.
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-muted block">
                Confirm new password
              </label>
              <div className="relative">
                <input
                  type={showPasswords.confirm ? "text" : "password"}
                  name="confirmPassword"
                  value={passwords.confirmPassword}
                  onChange={handleChange("confirmPassword")}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 pr-10 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none"
                  required
                  minLength={8}
                />
                <button
                  type="button"
                  onClick={toggleShowPassword("confirm")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  aria-label={showPasswords.confirm ? "Hide password" : "Show password"}
                >
                  {showPasswords.confirm ? "🙈" : "👁"}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={changingPassword}
              className="w-full h-10 rounded-lg bg-blue-500 text-white font-medium hover:bg-blue-600 transition-colors disabled:opacity-50"
            >
              {changingPassword ? "Changing..." : "Change password"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
