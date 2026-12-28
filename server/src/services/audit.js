import { redactForLog } from "../utils/redact.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";

/**
 * Append an audit log entry. Metadata is redacted defensively so raw
 * identifiers can never reach the audit collection.
 */
export const logAudit = async (db, entry, session) => {
  const now = new Date();
  const doc = {
    _id: undefined,
    actorId: toObjectId(entry.actorId),
    actorRole: entry.actorRole || null,
    action: String(entry.action || "unknown"),
    resourceType: entry.resourceType || null,
    resourceId:
      toObjectId(entry.resourceId) ||
      (entry.resourceId ? String(entry.resourceId) : null),
    serviceId: entry.serviceId || null,
    amount:
      entry.amount === undefined || entry.amount === null
        ? null
        : Number(entry.amount),
    currency: entry.currency || null,
    status: entry.status || null,
    metadata: redactForLog(entry.metadata || {}),
    createdAt: entry.createdAt || now,
  };
  delete doc._id;

  await db.collection("audit_logs").insertOne(doc, session ? { session } : {});
  return doc;
};

export const serializeAuditLog = (doc) => ({
  id: toObjectIdString(doc._id),
  actorId: toObjectIdString(doc.actorId),
  actorRole: doc.actorRole || null,
  action: doc.action,
  resourceType: doc.resourceType || null,
  resourceId: toObjectIdString(doc.resourceId) || doc.resourceId || null,
  serviceId: doc.serviceId || null,
  amount: doc.amount,
  currency: doc.currency,
  status: doc.status,
  metadata: doc.metadata || {},
  createdAt: doc.createdAt,
});
