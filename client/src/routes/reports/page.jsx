import { Activity, BarChart3, Download, TrendingUp } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

const ReportsPage = () => {
  const { mockMode } = useAuth();

  const reportCards = [
    {
      title: "Summary Report",
      description: "Placeholder for high-level DosaClick metrics.",
      value: mockMode ? "12 fake records" : "Coming soon",
      icon: BarChart3,
    },
    {
      title: "Activity Report",
      description: "Placeholder for activity and usage reporting.",
      value: mockMode ? "21 fake events" : "Coming soon",
      icon: Activity,
    },
    {
      title: "Growth Report",
      description: "Placeholder for growth and retention reporting.",
      value: mockMode ? "Sample only" : "Coming soon",
      icon: TrendingUp,
    },
  ];

  return (
    <div className="flex flex-col gap-y-4">
      <div>
        <h1 className="title">Reports</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Neutral placeholder for DosaClick reporting. Add your own report
          definitions and data sources here.
        </p>
      </div>

      <div
        role="status"
        className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
      >
        {mockMode
          ? "Mock mode: the values below are obviously fake placeholders."
          : "No report backend is connected yet. These are placeholder cards."}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {reportCards.map((card) => {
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
                <p className="text-xl font-semibold text-slate-900 dark:text-slate-50">
                  {card.value}
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {card.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="card">
        <div className="card-header gap-2">
          <Download size={18} className="text-slate-500" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            CSV export
          </p>
        </div>
        <div className="card-body text-sm text-slate-600 dark:text-slate-300">
          CSV helpers are kept in <code>src/utils/csvExport.js</code> and remain
          covered by tests. Wire them to your DosaClick report tables when those
          are defined.
        </div>
      </div>
    </div>
  );
};

export default ReportsPage;
