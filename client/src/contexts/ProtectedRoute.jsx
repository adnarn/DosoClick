import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext";
import PropTypes from "prop-types";

export const ProtectedRoute = ({ children, allowedRoles, staffRoles }) => {
  const { currentUser, loading } = useAuth();
  
  // If still loading user data from localStorage, show a loading indicator or nothing
  if (loading) {
    return <div className="flex items-center justify-center h-screen">Loading...</div>;
  }
  
  // If no user is logged in, redirect to login page
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  
  // If allowedRoles is specified and user's role is not in allowedRoles, redirect to unauthorized page
  if (allowedRoles && !allowedRoles.includes(currentUser.role)) {
    return <Navigate to="/unauthorized" replace />;
  }
  
  // If user is arena_staff and staffRoles is specified, check staffRole permissions
  if (currentUser.role === 'arena_staff' && staffRoles && !staffRoles.includes(currentUser.staffRole)) {
    return <Navigate to="/unauthorized" replace />;
  }
  
  // If user is authenticated and has the required role, render the children
  return children;
};

ProtectedRoute.propTypes = {
  children: PropTypes.node.isRequired,
  allowedRoles: PropTypes.arrayOf(PropTypes.string),
  staffRoles: PropTypes.arrayOf(PropTypes.string),
};
