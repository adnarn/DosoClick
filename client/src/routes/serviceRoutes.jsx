import { Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import PropTypes from "prop-types";

import { ProtectedRoute } from "@/contexts/ProtectedRoute";
import {
  ALL_ROLES,
  getAllowedRoles,
  isNimcService,
  isServiceAvailable,
  services,
} from "@/config/services";
import { useServiceAvailability } from "@/config/serviceAvailability";
import ServicePage from "@/routes/services/ServicePage";
import ServiceUnavailablePage from "@/routes/services/ServiceUnavailablePage";
import BulkJobPage from "@/routes/bulk/BulkJobPage";
import HistoryPage from "@/routes/history/page";
import WalletPage from "@/routes/wallet/page";
import UsersPage from "@/routes/users/page";
import PlaceholderPage from "@/routes/placeholder/page";

const renderCustomPage = (service) => {
  switch (service.page) {
    case "wallet":
      return <WalletPage />;
    case "history":
      return <HistoryPage />;
    case "team":
      return <UsersPage />;
    case "bulk-jobs":
      return <BulkJobPage service={service} />;
    case "feedback":
      return (
        <PlaceholderPage
          title="Feedback"
          description="Share suggestions or report a complaint."
        />
      );
    default:
      return null;
  }
};

const ServiceAvailabilityPending = ({ service }) => (
  <div className="flex flex-col gap-5">
    <div className="flex flex-col gap-1">
      <h1 className="title">{service.name}</h1>
      <p className="text-sm text-muted">{service.description}</p>
    </div>
    <section
      role="status"
      className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-5 text-sm text-muted sm:p-6"
    >
      <Loader2 className="size-4 animate-spin" />
      Checking service availability...
    </section>
  </div>
);

ServiceAvailabilityPending.propTypes = {
  service: PropTypes.shape({
    name: PropTypes.string.isRequired,
    description: PropTypes.string,
  }).isRequired,
};

export const ServiceRoute = ({ service }) => {
  const availability = useServiceAvailability();

  // Wait for the server's availability decision before redirecting a NIMC
  // route, so a hard refresh does not flash the "unavailable" page.
  if (isNimcService(service) && !availability.loaded) {
    return <ServiceAvailabilityPending service={service} />;
  }

  if (!isServiceAvailable(service, availability)) {
    return (
      <Navigate
        to={`/service-unavailable?service=${encodeURIComponent(service.id)}`}
        replace
      />
    );
  }

  if (service.page) {
    const customPage = renderCustomPage(service);
    if (customPage) return customPage;
  }

  return <ServicePage service={service} />;
};

ServiceRoute.propTypes = {
  service: PropTypes.shape({
    id: PropTypes.string.isRequired,
    page: PropTypes.string,
  }).isRequired,
};

/**
 * Route table generated from the single service catalogue.
 */
export const serviceRoutes = services.map((service) => ({
  path: service.route.replace(/^\//, ""),
  element: (
    <ProtectedRoute allowedRoles={getAllowedRoles(service)}>
      <ServiceRoute service={service} />
    </ProtectedRoute>
  ),
}));

export const serviceUnavailableRoute = {
  path: "service-unavailable",
  element: (
    <ProtectedRoute allowedRoles={ALL_ROLES}>
      <ServiceUnavailablePage />
    </ProtectedRoute>
  ),
};
