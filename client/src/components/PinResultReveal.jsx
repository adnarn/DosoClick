import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { toast } from "react-toastify";

import { useApi } from "@/contexts/ApiContext";

const REVEAL_DURATION_MS = 60_000;

const PinResultReveal = ({ requestId }) => {
  const { get } = useApi();
  const [values, setValues] = useState(null);
  const [loading, setLoading] = useState(false);
  const timeoutRef = useRef(null);

  const clearHideTimeout = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  useEffect(() => {
    setValues(null);
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, [requestId]);

  const reveal = async () => {
    if (values) {
      clearHideTimeout();
      setValues(null);
      return;
    }

    setLoading(true);
    try {
      const response = await get(`/requests/${encodeURIComponent(requestId)}/pin`);
      if (
        typeof response?.pin !== "string" ||
        typeof response?.serial !== "string"
      ) {
        throw new Error("The PIN result is unavailable.");
      }

      setValues({ pin: response.pin, serial: response.serial });
      clearHideTimeout();
      timeoutRef.current = window.setTimeout(() => {
        timeoutRef.current = null;
        setValues(null);
      }, REVEAL_DURATION_MS);
    } catch (error) {
      toast.error(error?.message || "Failed to reveal the PIN.");
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(
        `Serial: ${values.serial}\nPIN: ${values.pin}`,
      );
      toast.success("PIN details copied.");
    } catch (error) {
      toast.error(error?.message || "Failed to copy PIN details.");
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-amber-500">
        Warning: each PIN works five times on one candidate.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={reveal}
          disabled={loading}
          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
        >
          {loading ? "Loading PIN..." : values ? "Hide PIN" : "Reveal PIN"}
        </button>
        {values && (
          <button
            type="button"
            onClick={copy}
            className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink"
          >
            Copy PIN details
          </button>
        )}
      </div>
      {values && (
        <dl className="grid gap-1 text-xs text-ink">
          <div>
            <dt className="inline text-muted">Serial: </dt>
            <dd className="inline break-all">{values.serial}</dd>
          </div>
          <div>
            <dt className="inline text-muted">PIN: </dt>
            <dd className="inline break-all">{values.pin}</dd>
          </div>
        </dl>
      )}
    </div>
  );
};

PinResultReveal.propTypes = {
  requestId: PropTypes.string.isRequired,
};

export default PinResultReveal;
