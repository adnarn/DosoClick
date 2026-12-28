import { displayServiceInputs } from "../utils/encryption.js";

const NOTIFICATION_DETAILS = {
  claimed: { title: "Request claimed" },
  completed: { title: "Request completed" },
  rejected: { title: "Request rejected" },
  refunded: { title: "Refund issued" },
};

export const createRequestNotification = async ({
  db,
  session,
  request,
  type,
  createdAt = new Date(),
}) => {
  const detail = NOTIFICATION_DETAILS[type];
  if (!detail) throw new Error("Unsupported service request notification type.");
  if (!request?._id || !request.userId || !request.serviceId || !request.serviceName) {
    throw new Error("Service request is missing notification fields.");
  }

  const maskedSummary = Object.entries(
    displayServiceInputs(request.maskedInputs || {}),
  )
    .map(([name, value]) => `${name}: ${value}`)
    .join(", ");

  return db.collection("notifications").insertOne(
    {
      userId: request.userId,
      type,
      title: detail.title,
      body: maskedSummary
        ? `${request.serviceName} - ${maskedSummary}`
        : request.serviceName,
      requestId: request._id,
      serviceId: request.serviceId,
      readAt: null,
      createdAt,
    },
    session ? { session } : {},
  );
};
