import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { toast } from "react-toastify";

import { useApi } from "@/contexts/ApiContext";

const REVEAL_DURATION_MS = 60_000;

const PinResultReveal = ({
  requestId = null,
  pin: initialPin = null,
  serial: initialSerial = null,
}) => {
  const { get, getBlob } = useApi();
  const [values, setValues] = useState(null);
  const [loading, setLoading] = useState(false);
  const [cardLoading, setCardLoading] = useState(null);
  const [cardError, setCardError] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const timeoutRef = useRef(null);
  const previewUrlRef = useRef(null);

  const clearHideTimeout = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const revokePreviewUrl = () => {
    const current = previewUrlRef.current;
    previewUrlRef.current = null;
    if (
      current &&
      typeof URL !== "undefined" &&
      typeof URL.revokeObjectURL === "function"
    ) {
      URL.revokeObjectURL(current);
    }
  };

  const closePreview = () => {
    revokePreviewUrl();
    setPreviewUrl(null);
  };

  useEffect(() => {
    setValues(null);
    setCardError(null);
    revokePreviewUrl();
    setPreviewUrl(null);
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if (
        previewUrlRef.current &&
        typeof URL !== "undefined" &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, [initialPin, initialSerial, requestId]);

  const reveal = async () => {
    if (values) {
      clearHideTimeout();
      setValues(null);
      return;
    }

    setLoading(true);
    try {
      let response;
      if (typeof initialPin === "string" && initialPin) {
        response = {
          pin: initialPin,
          ...(typeof initialSerial === "string" && initialSerial
            ? { serial: initialSerial }
            : {}),
        };
      } else {
        if (!requestId) {
          throw new Error("The PIN result is unavailable.");
        }
        response = await get(
          `/requests/${encodeURIComponent(requestId)}/pin`,
        );
      }
      if (typeof response?.pin !== "string" || !response.pin) {
        throw new Error("The PIN result is unavailable.");
      }

      const serialValue =
        typeof response?.serial === "string" && response.serial
          ? response.serial
          : null;
      setValues({ pin: response.pin, serial: serialValue });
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
      const text = values.serial
        ? `Serial: ${values.serial}\nPIN: ${values.pin}`
        : `PIN: ${values.pin}`;
      await navigator.clipboard.writeText(text);
      toast.success("PIN details copied.");
    } catch (error) {
      toast.error(error?.message || "Failed to copy PIN details.");
    }
  };

  const fetchCard = async () => {
    if (!requestId) {
      throw new Error("The PIN card is unavailable.");
    }
    if (typeof getBlob !== "function") {
      throw new Error("The PIN card is unavailable.");
    }
    return getBlob(
      `/requests/${encodeURIComponent(requestId)}/pin-card`,
    );
  };

  const viewCard = async () => {
    setCardLoading("view");
    setCardError(null);
    try {
      const blob = await fetchCard();
      if (
        typeof URL === "undefined" ||
        typeof URL.createObjectURL !== "function"
      ) {
        throw new Error("Card preview is unavailable in this browser.");
      }
      const url = URL.createObjectURL(blob);
      revokePreviewUrl();
      previewUrlRef.current = url;
      setPreviewUrl(url);
    } catch (error) {
      const message = error?.message || "Failed to load the PIN card.";
      setCardError(message);
      toast.error(message);
    } finally {
      setCardLoading(null);
    }
  };

  const downloadCard = async () => {
    setCardLoading("download");
    setCardError(null);
    try {
      const blob = await fetchCard();
      if (
        typeof URL === "undefined" ||
        typeof URL.createObjectURL !== "function"
      ) {
        throw new Error("Card download is unavailable in this browser.");
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeId = String(requestId || "card").replace(
        /[^a-zA-Z0-9_-]+/g,
        "-",
      );
      link.href = url;
      link.download = `pin-card-${safeId}.pdf`;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => {
        if (
          typeof URL !== "undefined" &&
          typeof URL.revokeObjectURL === "function"
        ) {
          URL.revokeObjectURL(url);
        }
      }, 1000);
      toast.success("PIN card downloaded.");
    } catch (error) {
      const message = error?.message || "Failed to download the PIN card.";
      setCardError(message);
      toast.error(message);
    } finally {
      setCardLoading(null);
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
        <button
          type="button"
          onClick={viewCard}
          disabled={cardLoading !== null || !requestId}
          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
        >
          {cardLoading === "view" ? "Loading card..." : "View card"}
        </button>
        <button
          type="button"
          onClick={downloadCard}
          disabled={cardLoading !== null || !requestId}
          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
        >
          {cardLoading === "download" ? "Downloading..." : "Download PDF"}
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
      {cardError && (
        <p role="alert" className="text-xs text-rose-500">
          {cardError}
        </p>
      )}
      {values && (
        <dl className="grid gap-1 text-xs text-ink">
          {values.serial && (
            <div>
              <dt className="inline text-muted">Serial: </dt>
              <dd className="inline break-all">{values.serial}</dd>
            </div>
          )}
          <div>
            <dt className="inline text-muted">PIN: </dt>
            <dd className="inline break-all">{values.pin}</dd>
          </div>
        </dl>
      )}
      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="PIN card preview"
            className="flex h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold text-ink">
                PIN card preview
              </h2>
              <button
                type="button"
                onClick={closePreview}
                className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink"
              >
                Close
              </button>
            </div>
            <iframe
              title="PIN card"
              src={previewUrl}
              className="h-full w-full flex-1 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};

PinResultReveal.propTypes = {
  requestId: PropTypes.string,
  pin: PropTypes.string,
  serial: PropTypes.string,
};

export default PinResultReveal;
