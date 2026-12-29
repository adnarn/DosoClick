import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  KeyRound,
  Loader2,
  RefreshCw,
  Upload,
} from "lucide-react";
import { toast } from "react-toastify";

import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/contexts/ApiContext";
import { isStockService, services } from "@/config/services";
import { formatNaira } from "@/utils/formatNaira";

const PAGE_SIZE = 10;
const CSV_COLUMNS = "serviceId,pin,serial,batch,costPrice";
const SERIAL_REQUIRED_SERVICES = new Set([
  "waec-checker-pin",
  "waec-verification-pin",
]);

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "available", label: "Available" },
  { value: "sold", label: "Sold" },
  { value: "disabled", label: "Disabled" },
];

const STATUS_LABELS = {
  available: "Available",
  sold: "Sold",
  disabled: "Disabled",
};

const STATUS_CLASSES = {
  available: "bg-emerald-500/10 text-emerald-500",
  sold: "bg-sky-500/10 text-sky-500",
  disabled: "bg-rose-500/10 text-rose-400",
};

const PREVIEW_STATUS_CLASSES = {
  Valid: "bg-emerald-500/10 text-emerald-500",
  Invalid: "bg-rose-500/10 text-rose-400",
  Duplicate: "bg-amber-500/10 text-amber-500",
};

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
};

const readFileText = (file) => {
  if (typeof file?.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () =>
      reject(reader.error || new Error("Failed to read the CSV file."));
    reader.readAsText(file);
  });
};

const requiresSerialFor = (serviceId) =>
  SERIAL_REQUIRED_SERVICES.has(serviceId);

export default function AdminPinStockPage() {
  const { get, post, mockMode, apiConfigured } = useApi();
  const stockServices = useMemo(
    () => services.filter((service) => isStockService(service.id)),
    [],
  );
  const defaultServiceId = stockServices[0]?.id || "";

  const [selectedServiceId, setSelectedServiceId] = useState(defaultServiceId);
  const [statusFilter, setStatusFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState(null);
  const [lowStockThreshold, setLowStockThreshold] = useState(null);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);

  const [addForm, setAddForm] = useState({
    pin: "",
    serial: "",
    batch: "",
    costPrice: "",
  });
  const [addErrors, setAddErrors] = useState({});
  const [addSubmitting, setAddSubmitting] = useState(false);

  const fileInputRef = useRef(null);
  const [csvFile, setCsvFile] = useState(null);
  const [csvText, setCsvText] = useState("");
  const [csvPreview, setCsvPreview] = useState(null);
  const [csvPreviewLoading, setCsvPreviewLoading] = useState(false);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvError, setCsvError] = useState("");

  const [pendingAction, setPendingAction] = useState(null);
  const [actionReason, setActionReason] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  const selectedService =
    stockServices.find((service) => service.id === selectedServiceId) ||
    stockServices[0] ||
    null;
  const serialRequired = requiresSerialFor(selectedServiceId);

  const loadStock = useCallback(
    async ({ silent = false } = {}) => {
      if (!mockMode && !apiConfigured) {
        setError("API is not configured. Set VITE_API_URL in client/.env.");
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (!selectedServiceId) {
        setItems([]);
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");
      try {
        const params = new URLSearchParams({
          serviceId: selectedServiceId,
          page: String(page),
          limit: String(PAGE_SIZE),
        });
        if (statusFilter) params.set("status", statusFilter);
        if (batchFilter.trim()) params.set("batch", batchFilter.trim());
        const data = await get(
          `/admin/pin-stock?${params.toString()}`,
          { auth: true },
        );
        const nextItems = Array.isArray(data?.items) ? data.items : [];
        setItems(nextItems);
        setCounts(
          data?.counts && typeof data.counts === "object" ? data.counts : null,
        );
        setLowStockThreshold(
          data?.lowStockThreshold !== undefined
            ? Number(data.lowStockThreshold)
            : null,
        );
        setPagination(
          data?.pagination || {
            page,
            limit: PAGE_SIZE,
            total: nextItems.length,
            totalPages: nextItems.length ? 1 : 0,
          },
        );
      } catch (loadError) {
        setError(loadError?.message || "Failed to load PIN stock.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      apiConfigured,
      batchFilter,
      get,
      mockMode,
      page,
      selectedServiceId,
      statusFilter,
    ],
  );

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  const resetCsvState = () => {
    setCsvFile(null);
    setCsvText("");
    setCsvPreview(null);
    setCsvError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleServiceChange = (event) => {
    const nextServiceId = event.target.value;
    setSelectedServiceId(nextServiceId);
    setStatusFilter("");
    setBatchFilter("");
    setPage(1);
    setAddForm({ pin: "", serial: "", batch: "", costPrice: "" });
    setAddErrors({});
    setFeedback(null);
    resetCsvState();
  };

  const handleRefresh = () => {
    if (loading || refreshing) return;
    loadStock({ silent: true });
  };

  const runCsvPreview = async (text) => {
    if (!text) return;
    setCsvPreviewLoading(true);
    setCsvError("");
    try {
      const data = await post(
        "/admin/pin-stock/csv/preview",
        { csv: text, serviceId: selectedServiceId },
        { auth: true },
      );
      setCsvPreview(data && typeof data === "object" ? data : null);
    } catch (previewError) {
      setCsvPreview(null);
      setCsvError(previewError?.message || "Failed to preview CSV.");
    } finally {
      setCsvPreviewLoading(false);
    }
  };

  const handleCsvFileChange = async (event) => {
    const file = event.target.files?.[0] || null;
    setCsvError("");
    setCsvPreview(null);
    if (!file) {
      setCsvFile(null);
      setCsvText("");
      return;
    }
    setCsvFile(file);
    try {
      const text = await readFileText(file);
      setCsvText(text);
    } catch (readError) {
      setCsvText("");
      setCsvFile(null);
      setCsvError(readError?.message || "Failed to read the CSV file.");
    }
  };

  const handleCsvPreviewClick = async () => {
    if (!csvFile || csvPreviewLoading) return;
    let text = csvText;
    if (!text) {
      try {
        text = await readFileText(csvFile);
        setCsvText(text);
      } catch (readError) {
        setCsvError(
          readError?.message || "Failed to read the CSV file.",
        );
        return;
      }
    }
    if (!text) return;
    await runCsvPreview(text);
  };

  const handleCsvImport = async () => {
    if (!csvPreview || !csvText || csvImporting) return;
    const validCount = Number(csvPreview.summary?.valid) || 0;
    if (validCount < 1) return;
    setCsvImporting(true);
    setCsvError("");
    try {
      const data = await post(
        "/admin/pin-stock/csv/import",
        { csv: csvText, serviceId: selectedServiceId },
        { auth: true },
      );
      const insertedCount = Number(
        data?.insertedCount ?? data?.summary?.valid ?? 0,
      );
      toast.success(
        `Imported ${insertedCount} PIN${insertedCount === 1 ? "" : "s"}.`,
      );
      resetCsvState();
      await loadStock({ silent: true });
    } catch (importError) {
      setCsvError(importError?.message || "Failed to import CSV.");
    } finally {
      setCsvImporting(false);
    }
  };

  const handleDownloadTemplate = () => {
    if (
      typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      toast.error("Template download is not supported in this browser.");
      return;
    }
    const csv = `${CSV_COLUMNS}\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `pin-stock-template-${selectedServiceId}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
  };

  const handleAddSubmit = async (event) => {
    event.preventDefault();
    if (addSubmitting) return;
    const pin = addForm.pin.trim();
    const serial = addForm.serial.trim();
    const batch = addForm.batch.trim();
    const costRaw = addForm.costPrice.trim();
    const nextErrors = {};
    if (!pin) nextErrors.pin = "PIN is required.";
    if (serialRequired && !serial) {
      nextErrors.serial = "Serial number is required for WAEC PINs.";
    }
    if (
      costRaw !== "" &&
      (!Number.isFinite(Number(costRaw)) || Number(costRaw) < 0)
    ) {
      nextErrors.costPrice = "Enter a valid cost price.";
    }
    setAddErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setAddSubmitting(true);
    try {
      const body = { serviceId: selectedServiceId, pin };
      if (serial) body.serial = serial;
      if (batch) body.batch = batch;
      if (costRaw !== "") body.costPrice = Number(costRaw);
      await post("/admin/pin-stock", body, { auth: true });
      toast.success("PIN added to stock.");
      setFeedback({ tone: "success", message: "PIN added to stock." });
      setAddForm({ pin: "", serial: "", batch: "", costPrice: "" });
      setAddErrors({});
      await loadStock({ silent: true });
    } catch (addError) {
      const message = addError?.message || "Failed to add PIN.";
      setAddErrors({ form: message });
      toast.error(message);
    } finally {
      setAddSubmitting(false);
    }
  };

  const openAction = (type, item) => {
    if (actionLoading || !item?.id) return;
    setActionReason("");
    setActionError("");
    setPendingAction({ type, item });
  };

  const closeAction = () => {
    if (actionLoading) return;
    setPendingAction(null);
    setActionReason("");
    setActionError("");
  };

  const handleConfirmAction = async () => {
    if (!pendingAction || actionLoading) return;
    const { type, item } = pendingAction;
    const reason = actionReason.trim();
    if ((type === "replace" || type === "refund") && !reason) {
      setActionError("Reason is required.");
      return;
    }
    setActionLoading(true);
    setActionError("");
    try {
      const id = encodeURIComponent(item.id);
      if (type === "disable") {
        await post(`/admin/pin-stock/${id}/disable`, {}, { auth: true });
        toast.success("PIN disabled.");
        setFeedback({
          tone: "success",
          message: `PIN ${item.pinMasked || item.id} disabled.`,
        });
      } else if (type === "replace") {
        await post(`/admin/pin-stock/${id}/replace`, { reason }, { auth: true });
        toast.success("PIN replaced.");
        setFeedback({
          tone: "success",
          message: `PIN ${item.pinMasked || item.id} replaced with a new PIN.`,
        });
      } else {
        const response = await post(
          `/admin/pin-stock/${id}/refund`,
          { reason },
          { auth: true },
        );
        const refundReference = response?.refundReference || "—";
        toast.success("PIN refunded.");
        setFeedback({
          tone: "success",
          message: `PIN refunded successfully. Reference: ${refundReference}.`,
        });
      }
      setPendingAction(null);
      setActionReason("");
      await loadStock({ silent: true });
    } catch (actionRequestError) {
      const message =
        actionRequestError?.message ||
        `Failed to ${type} the selected PIN.`;
      setActionError(message);
      toast.error(message);
    } finally {
      setActionLoading(false);
    }
  };

  const previewRows = useMemo(() => {
    if (!csvPreview) return [];
    const build = (rows, status) =>
      (Array.isArray(rows) ? rows : []).map((row, index) => ({
        key: `${status}-${row?.row ?? index}-${index}`,
        status,
        ...row,
      }));
    return [
      ...build(csvPreview.valid, "Valid"),
      ...build(csvPreview.invalid, "Invalid"),
      ...build(csvPreview.duplicate, "Duplicate"),
    ].sort((left, right) => (Number(left.row) || 0) - (Number(right.row) || 0));
  }, [csvPreview]);

  const previewSummary = csvPreview?.summary || null;
  const previewValidCount = Number(previewSummary?.valid) || 0;

  const selectedCounts = counts?.[selectedServiceId] || null;
  const effectiveThreshold = Number(
    selectedCounts?.lowStockThreshold ?? lowStockThreshold ?? 5,
  );
  const lowStock = selectedCounts
    ? selectedCounts.lowStock === true ||
      Number(selectedCounts.available || 0) <= effectiveThreshold
    : false;
  const totalPages = Math.max(1, Number(pagination.totalPages) || 1);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            Admin panel
          </span>
          <div className="flex items-center gap-2">
            <KeyRound className="size-5 text-accent" aria-hidden="true" />
            <h1 className="title">PIN Stock</h1>
          </div>
          <p className="text-sm text-muted">
            Manage preloaded PINs for instant delivery, preview CSV imports
            before adding them, and replace or refund faulty PINs.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={loading || refreshing}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
        >
          <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <section className="rounded-xl border border-line bg-surface p-4">
        <label
          htmlFor="pin-stock-service"
          className="text-xs font-semibold uppercase tracking-wide text-muted"
        >
          Service
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <select
            id="pin-stock-service"
            value={selectedServiceId}
            onChange={handleServiceChange}
            className="h-10 w-full rounded-lg border border-line bg-app px-3 text-sm text-ink sm:max-w-sm"
          >
            {stockServices.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name} ({service.id})
              </option>
            ))}
          </select>
          <p className="text-xs text-muted">
            {serialRequired
              ? "WAEC PINs require a serial number."
              : "NECO PINs do not require a serial number (optional)."}
          </p>
        </div>
      </section>

      {lowStock && (
        <div
          role="alert"
          aria-label="Low stock warning"
          className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-5 flex-shrink-0 text-amber-400" />
          <p>
            Low stock: only{" "}
            <strong className="text-ink">
              {selectedCounts?.available ?? 0}
            </strong>{" "}
            PIN{(selectedCounts?.available ?? 0) === 1 ? "" : "s"} available for{" "}
            {selectedService?.name || selectedServiceId}. Add more PINs soon.
          </p>
        </div>
      )}

      <section
        aria-label="PIN stock counts"
        className="grid grid-cols-3 gap-3"
      >
        {[
          {
            label: "Available",
            value: selectedCounts?.available ?? 0,
            className: "text-emerald-400",
          },
          {
            label: "Sold",
            value: selectedCounts?.sold ?? 0,
            className: "text-sky-400",
          },
          {
            label: "Disabled",
            value: selectedCounts?.disabled ?? 0,
            className: "text-rose-400",
          },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-line bg-surface p-4"
          >
            <div className="text-xs text-muted">{card.label}</div>
            <div className={`mt-1 text-2xl font-semibold ${card.className}`}>
              {card.value}
            </div>
          </div>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section
          aria-labelledby="pin-stock-add-heading"
          className="rounded-xl border border-line bg-surface p-4"
        >
          <h2
            id="pin-stock-add-heading"
            className="text-base font-semibold text-ink"
          >
            Add single PIN
          </h2>
          <p className="mt-1 text-xs text-muted">
            PINs are encrypted at rest and never shown unmasked in the stock
            list.
          </p>
          <form
            onSubmit={handleAddSubmit}
            noValidate
            aria-label="Add single PIN form"
            className="mt-4 flex flex-col gap-3"
          >
            {addErrors.form && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
              >
                <AlertTriangle className="mt-0.5 size-4 flex-shrink-0" />
                <span>{addErrors.form}</span>
              </div>
            )}
            <div>
              <label
                htmlFor="pin-stock-pin"
                className="text-sm font-medium text-ink"
              >
                PIN
              </label>
              <input
                id="pin-stock-pin"
                name="pin"
                type="password"
                autoComplete="off"
                value={addForm.pin}
                onChange={(event) =>
                  setAddForm((previous) => ({
                    ...previous,
                    pin: event.target.value,
                  }))
                }
                disabled={addSubmitting}
                aria-invalid={Boolean(addErrors.pin) || undefined}
                placeholder="Paste or type the PIN"
                className="mt-1.5 h-10 w-full rounded-lg border border-line bg-app px-3 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-60"
              />
              {addErrors.pin && (
                <p role="alert" className="mt-1 text-xs font-medium text-rose-400">
                  {addErrors.pin}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="pin-stock-serial"
                className="text-sm font-medium text-ink"
              >
                Serial number
              </label>
              <input
                id="pin-stock-serial"
                name="serial"
                type="password"
                autoComplete="off"
                value={addForm.serial}
                onChange={(event) =>
                  setAddForm((previous) => ({
                    ...previous,
                    serial: event.target.value,
                  }))
                }
                disabled={addSubmitting}
                aria-invalid={Boolean(addErrors.serial) || undefined}
                placeholder={
                  serialRequired
                    ? "Required for WAEC PINs"
                    : "Optional for NECO PINs"
                }
                className="mt-1.5 h-10 w-full rounded-lg border border-line bg-app px-3 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-60"
              />
              {addErrors.serial && (
                <p role="alert" className="mt-1 text-xs font-medium text-rose-400">
                  {addErrors.serial}
                </p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="pin-stock-batch"
                  className="text-sm font-medium text-ink"
                >
                  Batch
                </label>
                <input
                  id="pin-stock-batch"
                  name="batch"
                  type="text"
                  value={addForm.batch}
                  onChange={(event) =>
                    setAddForm((previous) => ({
                      ...previous,
                      batch: event.target.value,
                    }))
                  }
                  disabled={addSubmitting}
                  placeholder="Optional batch label"
                  className="mt-1.5 h-10 w-full rounded-lg border border-line bg-app px-3 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="pin-stock-cost"
                  className="text-sm font-medium text-ink"
                >
                  Cost price (NGN)
                </label>
                <input
                  id="pin-stock-cost"
                  name="costPrice"
                  type="number"
                  min="0"
                  step="1"
                  value={addForm.costPrice}
                  onChange={(event) =>
                    setAddForm((previous) => ({
                      ...previous,
                      costPrice: event.target.value,
                    }))
                  }
                  disabled={addSubmitting}
                  placeholder="Optional"
                  className="mt-1.5 h-10 w-full rounded-lg border border-line bg-app px-3 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-60"
                />
                {addErrors.costPrice && (
                  <p
                    role="alert"
                    className="mt-1 text-xs font-medium text-rose-400"
                  >
                    {addErrors.costPrice}
                  </p>
                )}
              </div>
            </div>
            <button
              type="submit"
              disabled={addSubmitting}
              className="inline-flex h-10 w-fit items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {addSubmitting && <Loader2 className="size-4 animate-spin" />}
              {addSubmitting ? "Adding PIN..." : "Add PIN"}
            </button>
          </form>
        </section>

        <section
          aria-labelledby="pin-stock-csv-heading"
          className="rounded-xl border border-line bg-surface p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2
                id="pin-stock-csv-heading"
                className="text-base font-semibold text-ink"
              >
                Import PINs from CSV
              </h2>
              <p className="mt-1 text-xs text-muted">
                Preview shows valid, invalid and duplicate rows before anything
                is imported. The uploaded file is kept in memory only and is
                cleared after import.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line bg-app px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-2"
            >
              <Download className="size-3.5" />
              Download CSV template
            </button>
          </div>

          <div className="mt-3 rounded-lg border border-line bg-app px-3 py-2 text-xs text-muted">
            <p>
              Exact CSV columns for{" "}
              <span className="font-medium text-ink">
                {selectedService?.name || selectedServiceId}
              </span>
              :
            </p>
            <code className="mt-1 block break-all font-mono text-[11px] text-ink">
              {CSV_COLUMNS}
            </code>
            <p className="mt-1 text-[11px]">
              {serialRequired
                ? "serial is required for WAEC PINs. "
                : "serial is optional for NECO PINs. "}
              serviceId can be left blank to use the selected service.
            </p>
          </div>

          <div className="mt-3 flex flex-col gap-2">
            <label
              htmlFor="pin-stock-csv-file"
              className="text-xs font-medium text-muted"
            >
              CSV file
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                id="pin-stock-csv-file"
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileChange}
                disabled={csvPreviewLoading || csvImporting}
                className="block w-full max-w-xs text-xs text-muted file:mr-2 file:rounded-lg file:border file:border-line file:bg-app file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink"
              />
              <button
                type="button"
                onClick={handleCsvPreviewClick}
                disabled={!csvFile || csvPreviewLoading || csvImporting}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line bg-app px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {csvPreviewLoading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Upload className="size-3.5" />
                )}
                {csvPreviewLoading ? "Previewing..." : "Preview CSV"}
              </button>
            </div>
            {csvFile && (
              <p className="text-[11px] text-muted">
                Selected file:{" "}
                <span className="font-medium text-ink">{csvFile.name}</span>
              </p>
            )}
          </div>

          {csvError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              <AlertTriangle className="mt-0.5 size-4 flex-shrink-0" />
              <span>{csvError}</span>
            </div>
          )}

          {csvPreview && (
            <div className="mt-4 space-y-3">
              <div
                aria-label="CSV preview summary"
                className="grid grid-cols-3 gap-2"
              >
                {[
                  {
                    label: "Valid",
                    value: previewValidCount,
                    className: "text-emerald-400",
                  },
                  {
                    label: "Invalid",
                    value: Number(previewSummary?.invalid) || 0,
                    className: "text-rose-400",
                  },
                  {
                    label: "Duplicate",
                    value: Number(previewSummary?.duplicate) || 0,
                    className: "text-amber-400",
                  },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="rounded-lg border border-line bg-app p-2.5"
                  >
                    <div className="text-[11px] text-muted">{card.label}</div>
                    <div
                      className={`mt-0.5 text-lg font-semibold ${card.className}`}
                    >
                      {card.value}
                    </div>
                  </div>
                ))}
              </div>

              {previewRows.length > 0 && (
                <div className="max-h-64 overflow-auto rounded-lg border border-line">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <caption className="sr-only">
                      CSV preview rows before import
                    </caption>
                    <thead className="sticky top-0 bg-surface-2 text-[10px] uppercase text-muted">
                      <tr>
                        <th className="px-2 py-2">Row</th>
                        <th className="px-2 py-2">PIN</th>
                        <th className="px-2 py-2">Serial</th>
                        <th className="px-2 py-2">Status</th>
                        <th className="px-2 py-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {previewRows.map((row) => (
                        <tr key={row.key}>
                          <td className="px-2 py-1.5 text-muted">
                            {row.row ?? "—"}
                          </td>
                          <td className="break-all px-2 py-1.5 font-mono text-ink">
                            {row.pinMasked || "—"}
                          </td>
                          <td className="break-all px-2 py-1.5 font-mono text-ink">
                            {row.serialMasked || "—"}
                          </td>
                          <td className="px-2 py-1.5">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                PREVIEW_STATUS_CLASSES[row.status] ||
                                "bg-surface-2 text-muted"
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-muted">
                            {row.reason || "Ready to import"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <button
                type="button"
                onClick={handleCsvImport}
                disabled={csvImporting || previewValidCount < 1}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {csvImporting && <Loader2 className="size-4 animate-spin" />}
                {csvImporting
                  ? "Importing..."
                  : `Import ${previewValidCount} valid PIN${
                      previewValidCount === 1 ? "" : "s"
                    }`}
              </button>
            </div>
          )}
        </section>
      </div>

      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={
            feedback.tone === "error"
              ? "rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
              : "rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300"
          }
        >
          {feedback.message}
        </div>
      )}

      <section
        aria-label="PIN stock inventory"
        className="flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">
              Inventory — {selectedService?.name || selectedServiceId}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              PINs and serials are masked. Disable unsold PINs, or replace and
              refund faulty sold PINs with a recorded reason.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1 text-xs font-medium text-muted">
              <label htmlFor="pin-stock-status-filter">Status</label>
              <select
                id="pin-stock-status-filter"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-line bg-app px-3 text-sm text-ink"
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value || "all"} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1 text-xs font-medium text-muted">
              <label htmlFor="pin-stock-batch-filter">Filter by batch</label>
              <input
                id="pin-stock-batch-filter"
                type="text"
                value={batchFilter}
                onChange={(event) => {
                  setBatchFilter(event.target.value);
                  setPage(1);
                }}
                placeholder="All batches"
                className="h-9 w-36 rounded-lg border border-line bg-app px-3 text-sm text-ink placeholder:text-muted/70"
              />
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => loadStock()}
              className="font-semibold underline"
            >
              Retry
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[900px] divide-y divide-line text-sm">
            <caption className="sr-only">
              PIN stock inventory for{" "}
              {selectedService?.name || selectedServiceId}
            </caption>
            <thead className="bg-surface-2">
              <tr>
                {[
                  "PIN",
                  "Serial",
                  "Status",
                  "Batch",
                  "Cost",
                  "Updated",
                  "Actions",
                ].map((heading) => (
                  <th
                    key={heading}
                    className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-muted"
                  >
                    <span role="status">Loading PIN stock...</span>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-muted"
                  >
                    No PIN stock items found.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const status = String(item.status || "").toLowerCase();
                  const canDisable = status === "available";
                  const canReplaceOrRefund =
                    status === "sold" && !item.replacedAt && !item.refundedAt;
                  return (
                    <tr
                      key={item.id}
                      className="align-top transition-colors hover:bg-surface-2/60"
                    >
                      <td className="break-all px-4 py-3 font-mono text-xs text-ink">
                        {item.pinMasked || "—"}
                      </td>
                      <td className="break-all px-4 py-3 font-mono text-xs text-ink">
                        {item.serialMasked || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            STATUS_CLASSES[status] ||
                            "bg-surface-2 text-muted"
                          }`}
                        >
                          {STATUS_LABELS[status] || item.status || "Unknown"}
                        </span>
                        {item.refundedAt && (
                          <div className="mt-1 text-[11px] text-amber-400">
                            Refunded
                          </div>
                        )}
                        {item.replacedAt && (
                          <div className="mt-1 text-[11px] text-sky-400">
                            Replaced
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {item.batch || "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-ink">
                        {item.costPrice === null ||
                        item.costPrice === undefined
                          ? "—"
                          : formatNaira(Number(item.costPrice))}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {formatDate(item.updatedAt || item.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-start gap-1.5">
                          {canDisable && (
                            <button
                              type="button"
                              onClick={() => openAction("disable", item)}
                              disabled={actionLoading}
                              className="inline-flex min-h-8 items-center justify-center rounded-lg border border-line bg-app px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
                            >
                              Disable
                            </button>
                          )}
                          {canReplaceOrRefund && (
                            <>
                              <button
                                type="button"
                                onClick={() => openAction("replace", item)}
                                disabled={actionLoading}
                                className="inline-flex min-h-8 items-center justify-center rounded-lg border border-line bg-app px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-60"
                              >
                                Replace
                              </button>
                              <button
                                type="button"
                                onClick={() => openAction("refund", item)}
                                disabled={actionLoading}
                                className="inline-flex min-h-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-60"
                              >
                                Refund
                              </button>
                            </>
                          )}
                          {!canDisable && !canReplaceOrRefund && (
                            <span className="text-xs text-muted">
                              {item.refundedAt
                                ? "Refunded"
                                : item.replacedAt
                                  ? "Replaced"
                                  : "—"}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-2 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <span>
            {pagination.total === 0
              ? "No items"
              : `Page ${page} of ${totalPages} · ${pagination.total} item${
                  pagination.total === 1 ? "" : "s"
                }`}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              aria-label="Previous page"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1 || loading}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 disabled:opacity-50"
            >
              <ChevronLeft className="size-4" />
              Previous
            </button>
            <button
              type="button"
              aria-label="Next page"
              onClick={() =>
                setPage((current) => Math.min(totalPages, current + 1))
              }
              disabled={page >= totalPages || loading}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 disabled:opacity-50"
            >
              Next
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      </section>

      {pendingAction && (
        <ConfirmModal
          open={Boolean(pendingAction)}
          title={
            pendingAction.type === "disable"
              ? "Disable PIN"
              : pendingAction.type === "replace"
                ? "Replace faulty PIN"
                : "Refund faulty PIN"
          }
          tone="danger"
          confirmLabel={
            pendingAction.type === "disable"
              ? "Disable PIN"
              : pendingAction.type === "replace"
                ? "Replace PIN"
                : "Refund customer"
          }
          loadingLabel="Working..."
          loading={actionLoading}
          onCancel={closeAction}
          onConfirm={handleConfirmAction}
          message={
            <div className="space-y-3">
              {pendingAction.type === "disable" ? (
                <p>
                  Disable PIN{" "}
                  <span className="font-mono font-medium text-ink">
                    {pendingAction.item?.pinMasked || pendingAction.item?.id}
                  </span>{" "}
                  for {selectedService?.name || selectedServiceId}? It will no
                  longer be sold to customers.
                </p>
              ) : (
                <>
                  <p>
                    {pendingAction.type === "replace"
                      ? "Replace faulty PIN"
                      : "Refund customer for PIN"}{" "}
                    <span className="font-mono font-medium text-ink">
                      {pendingAction.item?.pinMasked || pendingAction.item?.id}
                    </span>
                    .{" "}
                    {pendingAction.type === "replace"
                      ? "A replacement PIN will be issued from available stock and the customer's PIN result will be updated."
                      : "The customer's wallet will be credited and the PIN request marked as refunded. This cannot be undone."}
                  </p>
                  <div>
                    <label
                      htmlFor="pin-stock-action-reason"
                      className="text-xs font-medium text-ink"
                    >
                      Reason
                    </label>
                    <textarea
                      id="pin-stock-action-reason"
                      aria-label="Reason"
                      rows={3}
                      value={actionReason}
                      onChange={(event) => setActionReason(event.target.value)}
                      disabled={actionLoading}
                      placeholder="Describe why this PIN is faulty"
                      className="mt-1 block w-full rounded-lg border border-line bg-app px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-60"
                    />
                  </div>
                </>
              )}
              {actionError && (
                <p
                  role="alert"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300"
                >
                  {actionError}
                </p>
              )}
            </div>
          }
        />
      )}
    </div>
  );
}
