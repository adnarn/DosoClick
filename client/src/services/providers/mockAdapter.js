import { createProviderAdapter } from "./base";
import { maskIdentifier } from "@/utils/mask";

/**
 * Mock provider adapter used when VITE_USE_MOCK=true (the default preview mode).
 * Every response is clearly labelled as fake and never contains raw NIN/BVN.
 */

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
  Object.entries(values || {}).map(([key, value]) => {
    const raw = value === undefined || value === null ? "" : String(value);
    const isSensitive = SENSITIVE_KEYS.has(key);
    return {
      label: labelForKey(key),
      value: isSensitive ? maskIdentifier(raw) : raw,
    };
  });

const buildMockResult = (prefix, title, values = {}) => {
  const fields = toSafeDetails(values);
  return {
    success: true,
    mock: true,
    status: "mock_completed",
    title: `Mock ${title}`,
    reference: nextReference(prefix),
    message: FAKE_MESSAGE,
    details: fields,
  };
};

const mockMethod =
  (prefix, title) =>
  async (values = {}) =>
    buildMockResult(prefix, title, values);

const mockImplementations = {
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
  placeholder: async (values = {}) =>
    buildMockResult("PLACEHOLDER", "placeholder result", values),
};

export const mockAdapter = createProviderAdapter(mockImplementations);

export default mockAdapter;
