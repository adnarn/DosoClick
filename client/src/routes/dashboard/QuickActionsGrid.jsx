import { Link } from "react-router-dom";
import PropTypes from "prop-types";

import {
  canAccessService,
  categories,
  isServiceAvailable,
  services,
} from "@/config/services";
import { useServiceAvailability } from "@/config/serviceAvailability";

const QuickActionsGrid = ({ user }) => {
  const availability = useServiceAvailability();
  const groups = categories
    .map((category) => ({
      ...category,
      services: services.filter(
        (service) =>
          service.category === category.id &&
          isServiceAvailable(service, availability) &&
          canAccessService(service, user),
      ),
    }))
    .filter((category) => category.services.length > 0);

  return (
    <section
      aria-labelledby="quick-actions-heading"
      className="flex flex-col gap-5"
    >
      <h2
        id="quick-actions-heading"
        className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted"
      >
        Quick actions
      </h2>

      {groups.length === 0 ? (
        <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-muted">
          No services are available for your role.
        </p>
      ) : (
        groups.map((category) => {
          const CategoryIcon = category.icon;

          return (
            <div
              key={category.id}
              aria-labelledby={`quick-category-${category.id}`}
            >
              <div className="mb-2 flex items-center gap-2">
                <CategoryIcon
                  size={15}
                  className="text-muted"
                />
                <h3
                  id={`quick-category-${category.id}`}
                  className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted"
                >
                  {category.label}
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                {category.services.map((service) => {
                  const Icon = service.icon;

                  return (
                    <Link
                      key={service.id}
                      to={service.route}
                      aria-label={service.name}
                      className="card-interactive group flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-app"
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="grid size-11 place-items-center rounded-xl bg-accent/10 text-accent transition-colors group-hover:bg-accent group-hover:text-white">
                          <Icon size={20} />
                        </span>
                        {service.badge && (
                          <span className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">
                            {service.badge}
                          </span>
                        )}
                      </span>
                      <span>
                        <span className="block text-sm font-semibold leading-tight text-ink">
                          {service.name}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-snug text-muted">
                          {service.description}
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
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
