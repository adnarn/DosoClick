import { ObjectId } from "mongodb";

export const isObjectIdString = (value) =>
  typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

export const toObjectId = (value) => {
  if (value instanceof ObjectId) return value;
  if (isObjectIdString(value)) return new ObjectId(value);
  return null;
};

export const toObjectIdString = (value) => {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value.toString === "function") return value.toString();
  return null;
};
