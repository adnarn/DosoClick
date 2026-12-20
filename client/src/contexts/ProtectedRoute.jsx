import PropTypes from "prop-types";
import { Navigate, useLocation } from "react-router-dom";

import { useAuth } from "@/contexts/AuthContext";

export const ProtectedRoute = ({ children, allowedRoles, staffRoles }) => {
  const { currentUser, initializing } = useAuth();
  const location = useLocation();

  if (initializing) {
    return (
      <div
        role="status"
        className="flex min-h-[40vh] items-center justify-center text-sm text-muted"
      >
        Checking session...
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (
    Array.isArray(allowedRoles) &&
    allowedRoles.length > 0 &&
    !allowedRoles.includes(currentUser.role)
  ) {
    return <Navigate to="/unauthorized" replace />;
  }

  if (
    Array.isArray(staffRoles) &&
    staffRoles.length > 0 &&
    !staffRoles.includes(currentUser.staffRole)
  ) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children;
};

ProtectedRoute.propTypes = {
  children: PropTypes.node.isRequired,
  allowedRoles: PropTypes.arrayOf(PropTypes.string),
  staffRoles: PropTypes.arrayOf(PropTypes.string),
};

export default ProtectedRoute;
