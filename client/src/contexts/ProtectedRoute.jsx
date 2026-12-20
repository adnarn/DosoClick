import PropTypes from "prop-types";

export const ProtectedRoute = ({ children }) => {
  // Login and role gating are temporarily disabled so the dashboard can be
  // reviewed without signing in. Restore the currentUser/allowedRoles/staffRoles
  // checks here when the login backend is added back.
  return children;
};

ProtectedRoute.propTypes = {
  children: PropTypes.node.isRequired,
  allowedRoles: PropTypes.arrayOf(PropTypes.string),
  staffRoles: PropTypes.arrayOf(PropTypes.string),
};
