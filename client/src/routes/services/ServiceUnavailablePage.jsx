import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Lock } from "lucide-react";

import {
  getDisabledReason,
  getServiceById,
  isNimcService,
} from "@/config/services";
import { useServiceAvailability } from "@/config/serviceAvailability";

const ServiceUnavailablePage = () => {
  const [searchParams] = useSearchParams();
  const availability = useServiceAvailability();
  const serviceId = searchParams.get("service");
  const service = serviceId ? getServiceById(serviceId) : null;
  const serverEntry = service ? availability.services[service.id] : null;
  const isNimcNotice = Boolean(
    (service && isNimcService(service) && !serverEntry?.enabled) ||
      searchParams.get("reason") === "nimc",
  );

  const reason = isNimcNotice
    ? serverEntry?.disabledReason || "Requires NIMC licence"
    : service
      ? getDisabledReason(service, availability) || "Service unavailable"
      : "Service unavailable";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
          Notice
        </span>
        <h1 className="title">{service?.name || "Service unavailable"}</h1>
        {service?.description && (
          <p className="text-sm text-muted">{service.description}</p>
        )}
      </div>

      <section className="rounded-2xl border border-amber-500/30 bg-surface p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-500">
            <Lock size={22} />
          </span>
          <div>
            <p className="font-semibold text-ink">{reason}</p>
            <p className="mt-1 text-sm text-muted">
              {isNimcNotice
                ? "This NIMC service is locked on the server. No request was sent and no wallet debit can be made."
                : "This service is currently unavailable. No request was sent and no wallet debit can be made."}
            </p>
          </div>
        </div>
      </section>

      <Link
        to="/"
        className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
      >
        <ArrowLeft size={16} />
        Back to dashboard
      </Link>
    </div>
  );
};

export default ServiceUnavailablePage;
