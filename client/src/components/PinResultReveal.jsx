import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { toast } from "react-toastify";

import { useApi } from "@/contexts/ApiContext";

const REVEAL_DURATION_MS = 60_000;

const normalizeEntries = (entries) =>
  (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && typeof entry.pin === "string" && entry.pin)
    .map((entry) => ({
      pin: entry.pin,
      serial:
        typeof entry.serial === "string" && entry.serial ? entry.serial : null,
    }));

const PinResultReveal = ({
  requestId = null,
  pin: initialPin = null,
  serial: initialSerial = null,
  pins: initialPins = null,
  quantity: initialQuantity = 1,
}) => {
  const { get, getBlob } = useApi();
  const [values, setValues] = useState(null);
  const [loading, setLoading] = useState(false);
  const [cardLoading, setCardLoading] = useState(null);
  const [cardError, setCardError] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const timeoutRef = useRef(null);
  const previewUrlRef = useRef(null);

  const providedEntries = normalizeEntries(
    Array.isArray(initialPins) && initialPins.length > 0
      ? initialPins
      : typeof initialPin === "string" && initialPin
        ? [
            {
              pin: initialPin,
              serial:
                typeof initialSerial === "string" && initialSerial
                  ? initialSerial
                  : null,
            },
          ]
        : [],
  );
  const providedSignature = providedEntries
    .map((entry) => `${entry.pin}\u0000${entry.serial || ""}`)
    .join("\u0001");
  const quantityHint = Math.max(
    Number(initialQuantity) || 1,
    providedEntries.length,
  );
  const isMulti =
    quantityHint > 1 || (Array.isArray(values) && values.length > 1);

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
  }, [providedSignature, requestId]);

  const reveal = async () => {
    if (values) {
      clearHideTimeout();
      setValues(null);
      return;
    }

    setLoading(true);
    try {
      let entries;
      if (providedEntries.length > 0) {
        entries = providedEntries;
      } else {
        if (!requestId) {
          throw new Error("The PIN result is unavailable.");
        }
        const response = await get(
          `/requests/${encodeURIComponent(requestId)}/pin`,
        );
        if (Array.isArray(response?.pins)) {
          if (
            response.pins.length === 0 ||
            response.pins.some(
              (entry) => typeof entry?.pin !== "string" || !entry.pin,
            )
          ) {
            throw new Error("The PIN result is unavailable.");
          }
          entries = response.pins.map((entry) => ({
            pin: entry.pin,
            serial:
              typeof entry.serial === "string" && entry.serial
                ? entry.serial
                : null,
          }));
        } else if (typeof response?.pin === "string" && response.pin) {
          entries = [
            {
              pin: response.pin,
              serial:
                typeof response.serial === "string" && response.serial
                  ? response.serial
                  : null,
            },
          ];
        } else {
          throw new Error("The PIN result is unavailable.");
        }
      }
      if (entries.length === 0) {
        throw new Error("The PIN result is unavailable.");
      }

      setValues(entries);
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
      const text =
        values.length === 1
          ? values[0].serial
            ? `Serial: ${values[0].serial}\nPIN: ${values[0].pin}`
            : `PIN: ${values[0].pin}`
          : values
              .map((entry, index) => {
                const lines = [`PIN ${index + 1}:`];
                if (entry.serial) lines.push(`Serial: ${entry.serial}`);
                lines.push(`PIN: ${entry.pin}`);
                return lines.join("\n");
              })
              .join("\n\n");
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

  const pinLabel = isMulti ? "PINs" : "PIN";

  return (
    <div className="space-y-2">
      <p className="text-xs text-amber-500">
        {isMulti
          ? "Warning: keep each PIN/token private and use it as instructed on its card."
          : "Warning: each PIN works five times on one candidate."}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={reveal}
          disabled={loading}
          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
        >
          {loading ? `Loading ${pinLabel}...` : values ? `Hide ${pinLabel}` : `Reveal ${pinLabel}`}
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
          {values.map((entry, index) => (
            <div
              key={`${entry.pin}-${index}`}
              className={
                values.length > 1
                  ? "space-y-0.5 rounded-lg border border-line bg-surface p-2"
                  : undefined
              }
            >
              {values.length > 1 && (
                <p className="font-semibold text-ink">PIN {index + 1}</p>
              )}
              {entry.serial && (
                <div>
                  <dt className="inline text-muted">Serial: </dt>
                  <dd className="inline break-all">{entry.serial}</dd>
                </div>
              )}
              <div>
                <dt className="inline text-muted">PIN: </dt>
                <dd className="inline break-all">{entry.pin}</dd>
              </div>
            </div>
          ))}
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
  pins: PropTypes.arrayOf(
    PropTypes.shape({
      pin: PropTypes.string,
      serial: PropTypes.string,
    }),
  ),
  quantity: PropTypes.number,
};

export default PinResultReveal;
