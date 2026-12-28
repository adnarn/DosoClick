import PropTypes from "prop-types";
import { Navigate, useLocation } from "react-router-dom";

import { useAuth } from "@/contexts/AuthContext";
import { getRoleHomePath } from "@/utils/access";

export const ProtectedRoute = ({ children, allowedRoles, staffRoles }) => {
  const {
    currentUser,
    initializing,
    initializationError,
    retrySessionRestore,
  } = useAuth();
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

  if (initializationError && !currentUser) {
    return (
      <div
        role="alert"
        className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-sm text-muted"
      >
        <p>Unable to restore your session.</p>
        <button type="button" onClick={retrySessionRestore}>
          Retry
        </button>
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (currentUser.role === "user" && currentUser.emailVerified === false) {
    return (
      <Navigate
        to="/auth/verify-email"
        replace
        state={{ from: location, email: currentUser.email }}
      />
    );
  }

  if (
    Array.isArray(allowedRoles) &&
    allowedRoles.length > 0 &&
    !allowedRoles.includes(currentUser.role)
  ) {
    return <Navigate to={getRoleHomePath(currentUser.role)} replace />;
  }

  if (
    Array.isArray(staffRoles) &&
    staffRoles.length > 0 &&
    !staffRoles.includes(currentUser.staffRole)
  ) {
    return <Navigate to={getRoleHomePath(currentUser.role)} replace />;
  }

  return children;
};

ProtectedRoute.propTypes = {
  children: PropTypes.node.isRequired,
  allowedRoles: PropTypes.arrayOf(PropTypes.string),
  staffRoles: PropTypes.arrayOf(PropTypes.string),
};

export default ProtectedRoute;
