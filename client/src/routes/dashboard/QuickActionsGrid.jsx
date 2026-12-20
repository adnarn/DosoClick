import { Link } from "react-router-dom";
import PropTypes from "prop-types";

import { quickActions } from "@/constants";
import { filterLinks } from "@/utils/access";

const QuickActionsGrid = ({ user }) => {
  const actions = filterLinks(quickActions, user);

  return (
    <section aria-labelledby="quick-actions-heading">
      <h2
        id="quick-actions-heading"
        className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted"
      >
        Quick actions
      </h2>

      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {actions.map((action) => {
          const Icon = action.icon;

          return (
            <Link
              key={action.title}
              to={action.path}
              className="card-interactive group flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-app"
            >
              <span className="grid size-11 place-items-center rounded-xl bg-accent/10 text-accent transition-colors group-hover:bg-accent group-hover:text-white">
                <Icon size={20} />
              </span>
              <span>
                <span className="block text-sm font-semibold leading-tight text-ink">
                  {action.title}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-muted">
                  {action.subtitle}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
};

QuickActionsGrid.propTypes = {
  user: PropTypes.shape({
    role: PropTypes.string,
    staffRole: PropTypes.string,
  }),
};

export default QuickActionsGrid;
