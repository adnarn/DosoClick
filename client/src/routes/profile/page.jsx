import { Mail, ShieldCheck, User } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

const ROLE_LABELS = {
  superadmin: "Super Admin",
  arena_owner: "Owner",
  arena_manager: "Manager",
  arena_staff: "Staff",
};

const ProfilePage = () => {
  const { currentUser, mockMode } = useAuth();
  const displayRole = ROLE_LABELS[currentUser?.role] || currentUser?.role || "User";

  return (
    <div className="flex flex-col gap-y-4">
      <div>
        <h1 className="title">Profile</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Neutral account placeholder for DosaClick.
        </p>
      </div>

      {mockMode && (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          Mock mode: the account details below are obviously fake demo data.
        </div>
      )}

      <div className="card max-w-xl">
        <div className="card-header">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Account details
          </p>
        </div>
        <div className="card-body gap-y-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <User size={20} />
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Name
              </p>
              <p className="font-medium text-slate-900 dark:text-slate-50">
                {currentUser?.name || currentUser?.username || "Demo User"}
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
                {currentUser?.email || "demo@dosaclick.local"}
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

          <p className="text-sm text-slate-600 dark:text-slate-400">
            Add DosaClick profile fields and save actions here when the backend
            contract is ready.
          </p>
        </div>
      </div>
    </div>
  );
};

export default ProfilePage;
