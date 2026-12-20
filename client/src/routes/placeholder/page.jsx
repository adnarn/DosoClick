import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Construction } from "lucide-react";
import PropTypes from "prop-types";

const PlaceholderPage = ({ title, description, links }) => {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="title">{title}</h1>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>

      <section className="card-interactive rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
            <Construction size={22} />
          </span>
          <div>
            <p className="font-semibold text-ink">Placeholder screen</p>
            <p className="text-sm text-muted">
              This workspace section is ready for your DosaClick backend and
              data.
            </p>
          </div>
        </div>
      </section>

      {links.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="card-interactive group flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-app"
            >
              <span>
                <span className="block font-semibold text-ink">
                  {link.label}
                </span>
                {link.description && (
                  <span className="block text-xs text-muted">
                    {link.description}
                  </span>
                )}
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-accent" />
            </Link>
          ))}
        </div>
      )}

      <Link
        to="/"
        className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
      >
        <ArrowLeft size={16} />
        Back to dashboard
      </Link>
    </div>
  );
};

PlaceholderPage.propTypes = {
  title: PropTypes.string.isRequired,
  description: PropTypes.string,
  links: PropTypes.arrayOf(
    PropTypes.shape({
      label: PropTypes.string.isRequired,
      to: PropTypes.string.isRequired,
      description: PropTypes.string,
    }),
  ),
};

PlaceholderPage.defaultProps = {
  description: "",
  links: [],
};

export default PlaceholderPage;
