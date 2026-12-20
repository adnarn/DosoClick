import { Navigate } from "react-router-dom";
import PropTypes from "prop-types";

import { ProtectedRoute } from "@/contexts/ProtectedRoute";
import {
  ALL_ROLES,
  getAllowedRoles,
  isServiceAvailable,
  services,
} from "@/config/services";
import ServicePage from "@/routes/services/ServicePage";
import ServiceUnavailablePage from "@/routes/services/ServiceUnavailablePage";
import HistoryPage from "@/routes/history/page";
import UsersPage from "@/routes/users/page";
import PlaceholderPage from "@/routes/placeholder/page";

const renderCustomPage = (page) => {
  switch (page) {
    case "wallet":
      return (
        <PlaceholderPage
          title="Wallet"
          description="Fund your wallet and view your balance."
        />
      );
    case "history":
      return <HistoryPage />;
    case "team":
      return <UsersPage />;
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

export const ServiceRoute = ({ service }) => {
  if (!isServiceAvailable(service)) {
    return (
      <Navigate
        to={`/service-unavailable?service=${encodeURIComponent(service.id)}`}
        replace
      />
    );
  }

  if (service.page) {
    const customPage = renderCustomPage(service.page);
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
