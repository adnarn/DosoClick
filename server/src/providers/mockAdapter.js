import { createProviderAdapter } from "./base.js";
import { maskIdentifier } from "../utils/mask.js";

const FAKE_MESSAGE =
  "Mock result only. No real provider was contacted and this is not real data.";

const SENSITIVE_KEYS = new Set(["nin", "bvn", "phone"]);

let referenceSequence = 0;

const nextReference = (prefix) => {
  referenceSequence += 1;
  return `MOCK-${prefix}-${String(referenceSequence).padStart(4, "0")}`;
};

const labelForKey = (key) =>
  String(key)
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (character) => character.toUpperCase());

const toSafeDetails = (values = {}) =>
  Object.entries(values || {})
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => {
      const raw = String(value);
      return {
        label: labelForKey(key),
        value: SENSITIVE_KEYS.has(key) ? maskIdentifier(raw) : raw,
      };
    });

const buildMockResult = (prefix, title, values = {}) => ({
  success: true,
  mock: true,
  status: "mock_completed",
  title: `Mock ${title}`,
  reference: nextReference(prefix),
  message: FAKE_MESSAGE,
  details: toSafeDetails(values),
});

const mockMethod = (prefix, title) => async (values = {}) =>
  buildMockResult(prefix, title, values);

export const mockAdapter = createProviderAdapter({
  verifyNin: mockMethod("NIN", "NIN verification result"),
  verifyBvn: mockMethod("BVN", "BVN verification result"),
  verifyNinWithPhone: mockMethod(
    "NIMC-NIN-PHONE",
    "NIN phone verification result",
  ),
  checkResult: mockMethod("RESULT", "result check"),
  verifyCertificate: mockMethod("CERT", "certificate verification result"),
  verifyToken: mockMethod("TOKEN", "e-verification token result"),
  checkAdmissionStatus: mockMethod("ADMISSION", "admission status result"),
  getAdmissionLetter: mockMethod("LETTER", "admission letter result"),
  uploadResult: mockMethod("UPLOAD", "result upload confirmation"),
  purchaseData: mockMethod("DATA", "data bundle purchase result"),
  ninPersonalization: mockMethod("NIMC-PERSON", "NIN personalization result"),
  ninValidation: mockMethod("NIMC-VALIDATE", "NIN validation result"),
  modValidation: mockMethod("NIMC-MOD", "MOD validation result"),
  ipeClearance: mockMethod("NIMC-IPE", "IPE clearance result"),
  placeholder: mockMethod("PLACEHOLDER", "placeholder result"),
});

export default mockAdapter;
