import { useEffect } from "react";
import PropTypes from "prop-types";

import { useApi } from "@/contexts/ApiContext";
import { useAuth } from "@/contexts/AuthContext";
import {
  loadServiceAvailability,
  resetServiceAvailability,
} from "@/config/serviceAvailability";

/**
 * Loads server-driven service availability whenever a signed-in user changes.
 * Locked services remain locked until the server says otherwise.
 */
export const ServiceAvailabilityProvider = ({ children }) => {
  const { currentUser } = useAuth();
  const { get, mockMode, apiConfigured } = useApi();
  const userId = currentUser?.id || currentUser?._id || null;

  useEffect(() => {
    if (!userId) {
      resetServiceAvailability();
      return;
    }
    if (!mockMode && !apiConfigured) return;
    loadServiceAvailability(get, { force: true });
  }, [apiConfigured, get, mockMode, userId]);

  return children;
};

ServiceAvailabilityProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default ServiceAvailabilityProvider;
