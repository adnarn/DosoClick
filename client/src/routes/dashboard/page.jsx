import { Activity, BarChart3, Database, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { formatNaira } from "@/utils/formatNaira";

const DashboardPage = () => {
  const { currentUser, mockMode } = useAuth();

  const cards = [
    {
      title: "Demo Accounts",
      value: mockMode ? "12 (fake)" : "Placeholder",
      hint: "Replace with your account metric",
      icon: Users,
    },
    {
      title: "Demo Managers",
      value: mockMode ? "3 (fake)" : "Placeholder",
      hint: "Replace with your manager metric",
      icon: Database,
    },
    {
      title: "Demo Activity",
      value: mockMode ? "21 (fake)" : "Placeholder",
      hint: "Replace with your activity metric",
      icon: Activity,
    },
    {
      title: "Demo Revenue",
      value: mockMode ? `${formatNaira(145000)} (fake)` : "Placeholder",
      hint: "Replace with your revenue metric",
      icon: BarChart3,
    },
  ];

  return (
    <div className="flex flex-col gap-y-4">
      <div>
        <h1 className="title">DosaClick Dashboard</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Minimal placeholder home. {" "}
          {currentUser?.username
            ? `Signed in as ${currentUser.username}.`
            : "Sign in to get started."}
        </p>
      </div>

      {mockMode ? (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          Mock mode is on (<code>VITE_USE_MOCK=true</code>). Every value on this
          page is obviously fake sample data. No backend is contacted.
        </div>
      ) : (
        <div
          role="status"
          className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
        >
          This is a placeholder dashboard. Configure your backend with{" "}
          <code>VITE_API_URL</code>, or enable mock mode with{" "}
          <code>VITE_USE_MOCK=true</code> to explore the shell without a server.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="card">
              <div className="card-header">
                <div className="flex items-center gap-3">
                  <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
                    <Icon size={22} />
                  </div>
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                    {card.title}
                  </p>
                </div>
              </div>
              <div className="card-body">
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-50">
                  {card.value}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {card.hint}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="card">
        <div className="card-header">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Next steps
          </p>
        </div>
        <div className="card-body text-sm text-slate-600 dark:text-slate-300">
          <p>
            Replace these placeholder cards with DosaClick metrics once the API
            contract is ready. Navigation, auth guards, shared modals, toasts,
            and formatting/CSV helpers are already wired up.
          </p>
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;
