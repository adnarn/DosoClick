import {
  AUTO_SERVICE_IDS,
  getServiceFulfilment,
  isAutoService,
} from "../../../shared/serviceFulfilment.mjs";
import { getBulkServiceDefinition } from "../../../shared/bulkServices.mjs";

export { AUTO_SERVICE_IDS, getServiceFulfilment, isAutoService };

export const ROLES = ["user", "staff", "admin"];
export const ALL_ROLES = ROLES;
export const STAFF_ROLES = ["staff", "admin"];

const NIN_FIELD = {
  name: "nin",
  label: "NIN",
  placeholder: "Enter 11-digit NIN",
  inputMode: "numeric",
  maxLength: 11,
  autoComplete: "off",
  sensitive: true,
  validation: "nin",
  required: true,
};

const BVN_FIELD = {
  name: "bvn",
  label: "BVN",
  placeholder: "Enter 11-digit BVN",
  inputMode: "numeric",
  maxLength: 11,
  autoComplete: "off",
  sensitive: true,
  validation: "bvn",
  required: true,
};

const PHONE_FIELD = {
  name: "phone",
  label: "Phone number",
  type: "tel",
  placeholder: "08012345678",
  autoComplete: "off",
  sensitive: true,
  validation: "phone",
  required: true,
};

const EMAIL_FIELD = {
  name: "email",
  label: "Email",
  type: "email",
  placeholder: "you@example.com",
  autoComplete: "off",
  sensitive: true,
  validation: "email",
  required: true,
};

const DELIVERY_EMAIL_FIELD = {
  name: "deliveryEmail",
  label: "Delivery email",
  type: "email",
  placeholder: "you@example.com",
  autoComplete: "off",
  sensitive: true,
  validation: "email",
  required: false,
  requiredGroup: "deliveryContact",
};

const DELIVERY_PHONE_FIELD = {
  name: "deliveryPhone",
  label: "Delivery phone",
  type: "tel",
  placeholder: "08012345678",
  inputMode: "numeric",
  autoComplete: "off",
  sensitive: true,
  validation: "phone",
  required: false,
  requiredGroup: "deliveryContact",
};

const EXAM_NUMBER_FIELD = {
  name: "examNumber",
  label: "Exam number",
  placeholder: "e.g. 12345678",
  autoComplete: "off",
  validation: "examNumber",
  required: true,
};

const EXAM_NUMBER_10_FIELD = {
  name: "examNumber",
  label: "Exam number",
  placeholder: "e.g. 0123456789",
  inputMode: "numeric",
  maxLength: 10,
  autoComplete: "off",
  validation: "examNumber10",
  required: true,
};

const REGISTRATION_NUMBER_FIELD = {
  name: "registrationNumber",
  label: "Registration number",
  placeholder: "e.g. 1234567890AB",
  autoComplete: "off",
  validation: "examNumber",
  required: true,
};

const REG_NUMBER_FIELD = {
  name: "regNumber",
  label: "Registration number",
  placeholder: "e.g. 1234567890AB",
  autoComplete: "off",
  validation: "examNumber",
  required: true,
};

const YEAR_FIELD = {
  name: "year",
  label: "Exam year",
  placeholder: "e.g. 2025",
  inputMode: "numeric",
  maxLength: 4,
  autoComplete: "off",
  validation: "year",
  required: true,
};

const EXAM_YEAR_FIELD = {
  name: "examYear",
  label: "Exam year",
  placeholder: "e.g. 2025",
  inputMode: "numeric",
  maxLength: 4,
  autoComplete: "off",
  validation: "year",
  required: true,
};

const WAEC_EXAM_TYPE_FIELD = {
  name: "examType",
  label: "Exam type",
  type: "select",
  options: ["WASSCE", "NOV/DEC"],
  validation: "choice",
  required: true,
};

const NECO_EXAM_TYPE_FIELD = {
  name: "examType",
  label: "Exam type",
  type: "select",
  options: ["SSCE", "BECE"],
  validation: "choice",
  required: true,
};

const TOKEN_FIELD = {
  name: "verificationCode",
  label: "Verification code",
  placeholder: "Enter verification code",
  autoComplete: "off",
  sensitive: true,
  validation: "token",
  required: true,
};

const VERIFICATION_CODE_FIELD = {
  name: "verificationCode",
  label: "Verification code",
  placeholder: "Enter verification code",
  autoComplete: "off",
  sensitive: true,
  validation: "token",
  required: true,
};

const SERVICE_TYPE_FIELD = {
  name: "serviceType",
  label: "Service type",
  type: "select",
  options: ["call-up letter", "exclusion letter"],
  validation: "choice",
  required: true,
};

const IDENTIFIER_FIELD = {
  name: "identifier",
  label: "Identifier",
  placeholder: "e.g. NYSC/2025/123456",
  autoComplete: "off",
  validation: "examNumber",
  required: true,
};

const FIRST_NAME_FIELD = {
  name: "firstName",
  label: "First name",
  placeholder: "Enter first name",
  autoComplete: "off",
  validation: "name",
  required: true,
};

const LAST_NAME_FIELD = {
  name: "lastName",
  label: "Last name",
  placeholder: "Enter last name",
  autoComplete: "off",
  validation: "name",
  required: true,
};

const DATE_OF_BIRTH_FIELD = {
  name: "dateOfBirth",
  label: "Date of birth",
  type: "date",
  autoComplete: "off",
  validation: "dob",
  required: true,
};

const MOD_NUMBER_FIELD = {
  name: "modNumber",
  label: "MOD number",
  placeholder: "Enter MOD number",
  autoComplete: "off",
  validation: "token",
  required: true,
};

const NETWORK_FIELD = {
  name: "network",
  label: "Network",
  type: "select",
  options: ["MTN", "Airtel", "Glo", "9mobile"],
  validation: "choice",
  required: true,
};

const BUNDLE_FIELD = {
  name: "bundle",
  label: "Data bundle",
  type: "select",
  options: ["500MB", "1GB", "2GB", "5GB", "10GB"],
  validation: "choice",
  required: true,
};

const PIN_CHECKLIST = [
  "Confirm the customer's payment was successful.",
  "Purchase the PIN from the official portal.",
  "Send the PIN to the customer's delivery contact.",
  "Mark the request completed with a delivery note.",
];

const PIN_FAILURE_REASONS = [
  "Portal unavailable",
  "Payment declined by portal",
  "Invalid delivery contact",
  "PIN out of stock",
  "Customer requested cancellation",
];

const RESULT_CHECK_CHECKLIST = [
  "Confirm the request details and payment.",
  "Check the result on the official portal.",
  "Save or download the result slip.",
  "Upload the result and mark completed.",
  "If it cannot be checked, mark failed with a preset reason.",
];

const RESULT_CHECK_FAILURE_REASONS = [
  "Incorrect exam number",
  "Incorrect exam year",
  "Incorrect exam type",
  "Result not found on portal",
  "Portal unavailable",
  "Customer requested cancellation",
];

const VERIFICATION_CHECKLIST = [
  "Confirm the request details and payment.",
  "Verify the certificate on the official portal.",
  "Save the verification report or screenshot.",
  "Upload the report and mark completed.",
];

const VERIFICATION_FAILURE_REASONS = [
  "Incorrect exam number",
  "Incorrect exam year",
  "Incorrect exam type",
  "Certificate not found on portal",
  "Portal unavailable",
];

const UPLOAD_CHECKLIST = [
  "Confirm the candidate and registration details.",
  "Upload the O'Level result on the official portal.",
  "Confirm the upload was accepted.",
  "Attach the confirmation and mark completed.",
];

const UPLOAD_FAILURE_REASONS = [
  "Incorrect registration number",
  "Invalid verification code",
  "Phone number invalid",
  "Portal rejected the upload",
  "Portal unavailable",
];

const NYSC_CHECKLIST = [
  "Confirm the NYSC request type and identifier.",
  "Process the request on the official NYSC portal.",
  "Download the call-up or exclusion letter.",
  "Upload the document and mark completed.",
];

const NYSC_FAILURE_REASONS = [
  "Incorrect identifier",
  "Request type mismatch",
  "Record not found",
  "Portal unavailable",
  "Customer requested cancellation",
];

const AUTO_CHECKLIST = [
  "Confirm the payment was debited.",
  "Review the provider response.",
  "Mark completed or mark failed with a refund.",
];

const AUTO_FAILURE_REASONS = [
  "Provider unavailable",
  "Invalid input details",
  "Record not found with provider",
  "Duplicate request",
];

const DATA_CHECKLIST = [
  "Confirm payment and data bundle details.",
  "Send the bundle to the customer's phone number.",
  "Mark completed when delivery is confirmed.",
];

const DATA_FAILURE_REASONS = [
  "Invalid phone number",
  "Network unavailable",
  "Bundle out of stock",
  "Customer requested cancellation",
];

const ACCOUNT_CHECKLIST = [
  "Account pages do not need manual fulfilment.",
  "Confirm no request payment was debited.",
  "Close any accidental request immediately.",
];

const ACCOUNT_FAILURE_REASONS = ["Not applicable to account pages"];

const service = (definition) => {
  const costPrice = definition.costPrice ?? definition.price ?? 0;
  return {
    currency: "NGN",
    enabled: true,
    nimc: false,
    requestable: true,
    requiredRoles: ALL_ROLES,
    inputs: [],
    bulk: null,
    ...definition,
    costPrice,
    price: costPrice,
    // Inverted default: manual unless the id is in AUTO_SERVICE_IDS.
    fulfilment: getServiceFulfilment(definition.id),
    manual: !isAutoService(definition.id),
  };
};

/**
 * Server-side authoritative catalogue. Prices, enabled state, roles, and
 * input schemas are always read from here, never from client payloads.
 */
export const services = [
  service({
    id: "nin-verification",
    name: "NIN Verification V1",
    category: "identity",
    subgroup: "NIN Verification",
    description: "Verify a National Identity Number (NIN).",
    costPrice: 1000,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    providerKey: "identity.nin",
    inputs: [NIN_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
  }),
  service({
    id: "nin-verification-v2",
    name: "NIN Verification V2",
    category: "identity",
    subgroup: "NIN Verification",
    description: "Verify a National Identity Number (NIN) — provider V2.",
    costPrice: 1200,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    providerKey: "identity.nin.v2",
    enabled: false,
    badge: "Coming soon",
    inputs: [NIN_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
  }),
  service({
    id: "nin-verification-v3",
    name: "NIN Verification V3",
    category: "identity",
    subgroup: "NIN Verification",
    description: "Verify a National Identity Number (NIN) — provider V3.",
    costPrice: 1500,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    providerKey: "identity.nin.v3",
    enabled: false,
    badge: "Coming soon",
    inputs: [NIN_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
  }),
  service({
    id: "phone-verification",
    name: "Phone Number Verification V1",
    category: "identity",
    subgroup: "Phone Number Verification",
    description: "Verify a phone number and its owner.",
    costPrice: 500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "identity.phone",
    inputs: [PHONE_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
  }),
  service({
    id: "phone-verification-v2",
    name: "Phone Number Verification V2",
    category: "identity",
    subgroup: "Phone Number Verification",
    description: "Verify a phone number and its owner — provider V2.",
    costPrice: 600,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "identity.phone.v2",
    enabled: false,
    badge: "Coming soon",
    inputs: [PHONE_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
  }),
  service({
    id: "phone-verification-v3",
    name: "Phone Number Verification V3",
    category: "identity",
    subgroup: "Phone Number Verification",
    description: "Verify a phone number and its owner — provider V3.",
    costPrice: 700,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "identity.phone.v3",
    enabled: false,
    badge: "Coming soon",
    inputs: [PHONE_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
  }),
  service({
    id: "bvn-verification",
    name: "BVN Verification V1",
    category: "identity",
    subgroup: "BVN Verification",
    description: "Verify a Bank Verification Number (BVN).",
    costPrice: 1500,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    providerKey: "identity.bvn",
    inputs: [BVN_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
  }),
  service({
    id: "bvn-retrieval-by-phone",
    name: "BVN Retrieval by Phone Number",
    category: "identity",
    subgroup: "BVN Verification",
    description:
      "Retrieve a Bank Verification Number (BVN) using a registered phone number.",
    costPrice: 2000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "identity.bvn.retrievalByPhone",
    enabled: false,
    badge: "Coming soon",
    inputs: [PHONE_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
  }),

  service({
    id: "waec-checker-pin",
    resultType: "pin",
    name: "Checker PIN",
    category: "waec",
    description: "Buy a WAEC result checker PIN.",
    costPrice: 3500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    providerKey: "waec.pin",
    inputs: [DELIVERY_EMAIL_FIELD, DELIVERY_PHONE_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
  }),
  service({
    id: "waec-result-check",
    name: "Result Check",
    category: "waec",
    description: "Check WAEC examination results.",
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "waec.result",
    inputs: [EXAM_NUMBER_10_FIELD, EXAM_YEAR_FIELD, WAEC_EXAM_TYPE_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),
  service({
    id: "waec-verification-pin",
    resultType: "pin",
    name: "Verification PIN",
    category: "waec",
    description: "Buy a WAEC verification PIN.",
    costPrice: 5000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    providerKey: "waec.verificationPin",
    inputs: [DELIVERY_EMAIL_FIELD, DELIVERY_PHONE_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
  }),
  service({
    id: "waec-verification",
    name: "Verification",
    category: "waec",
    description: "Verify a WAEC result certificate.",
    costPrice: 2500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "waec.verification",
    inputs: [EXAM_NUMBER_10_FIELD, EXAM_YEAR_FIELD, WAEC_EXAM_TYPE_FIELD],
    adminChecklist: VERIFICATION_CHECKLIST,
    failureReasons: VERIFICATION_FAILURE_REASONS,
  }),

  service({
    id: "neco-token",
    resultType: "pin",
    name: "Token",
    category: "neco",
    description: "Buy a NECO token.",
    costPrice: 3000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    providerKey: "neco.pin",
    inputs: [DELIVERY_EMAIL_FIELD, DELIVERY_PHONE_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
  }),
  service({
    id: "neco-result-check",
    name: "Result Check",
    category: "neco",
    description: "Check NECO examination results.",
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "neco.result",
    inputs: [REG_NUMBER_FIELD, EXAM_YEAR_FIELD, NECO_EXAM_TYPE_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),
  service({
    id: "neco-everify-pin",
    resultType: "pin",
    name: "e-Verify PIN",
    category: "neco",
    description: "Buy a NECO e-verify PIN.",
    costPrice: 4500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    providerKey: "neco.everifyPin",
    inputs: [DELIVERY_EMAIL_FIELD, DELIVERY_PHONE_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
  }),
  service({
    id: "neco-everification-token",
    name: "e-Verification Token",
    category: "neco",
    description: "Request or verify an NECO e-verification token.",
    costPrice: 2500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    providerKey: "neco.token",
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
  }),

  service({
    id: "nbais-result-check",
    name: "Result Check",
    category: "nbais",
    description: "Check NBAIS examination results.",
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "nbais.result",
    inputs: [EXAM_NUMBER_FIELD, EXAM_YEAR_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),

  service({
    id: "jamb-admission-status",
    name: "Admission Status",
    category: "jamb",
    description: "Check JAMB admission status.",
    costPrice: 1200,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "jamb.admission",
    inputs: [REG_NUMBER_FIELD, PHONE_FIELD, EMAIL_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),
  service({
    id: "jamb-admission-letter",
    name: "Admission Letter",
    category: "jamb",
    description: "Retrieve a JAMB admission letter.",
    costPrice: 2000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "jamb.letter",
    inputs: [REG_NUMBER_FIELD, PHONE_FIELD, EMAIL_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),
  service({
    id: "jamb-original-result",
    name: "Original Result",
    category: "jamb",
    description: "Retrieve the original JAMB result.",
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "jamb.result",
    inputs: [REG_NUMBER_FIELD, PHONE_FIELD, EMAIL_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),
  service({
    id: "jamb-olevel-upload",
    name: "O'Level Upload",
    category: "jamb",
    description: "Upload an O'Level result on the JAMB portal.",
    costPrice: 2500,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    providerKey: "jamb.olevelUpload",
    inputs: [REG_NUMBER_FIELD, PHONE_FIELD, VERIFICATION_CODE_FIELD],
    adminChecklist: UPLOAD_CHECKLIST,
    failureReasons: UPLOAD_FAILURE_REASONS,
  }),
  service({
    id: "jamb-upload-verification-code",
    name: "Upload with Verification Code",
    category: "jamb",
    description: "Upload an O'Level result using a verification code.",
    costPrice: 2500,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    providerKey: "jamb.upload",
    inputs: [REGISTRATION_NUMBER_FIELD, TOKEN_FIELD],
    adminChecklist: UPLOAD_CHECKLIST,
    failureReasons: UPLOAD_FAILURE_REASONS,
  }),

  service({
    id: "nysc-services",
    name: "NYSC Services",
    category: "nysc",
    description: "Request NYSC call-up or exclusion letters.",
    costPrice: 2500,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    providerKey: "nysc.services",
    inputs: [SERVICE_TYPE_FIELD, IDENTIFIER_FIELD, EMAIL_FIELD],
    adminChecklist: NYSC_CHECKLIST,
    failureReasons: NYSC_FAILURE_REASONS,
  }),

  service({
    id: "data-services",
    name: "Data Services",
    category: "data",
    description: "Buy affordable data bundles for any network.",
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    providerKey: "data.services",
    inputs: [PHONE_FIELD, NETWORK_FIELD, BUNDLE_FIELD],
    adminChecklist: DATA_CHECKLIST,
    failureReasons: DATA_FAILURE_REASONS,
  }),

  service({
    id: "nimc-nin-personalization",
    name: "NIN Personalization",
    category: "nimc",
    description: "Request NIN personalization for a citizen.",
    costPrice: 5000,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    providerKey: "nimc.personalization",
    nimc: true,
    inputs: [
      NIN_FIELD,
      FIRST_NAME_FIELD,
      LAST_NAME_FIELD,
      DATE_OF_BIRTH_FIELD,
    ],
    // Bulk submission settings. The single trackingIdPattern value controls
    // both the allowed characters and the length limit for every pasted input.
    bulk: getBulkServiceDefinition("nimc-nin-personalization"),
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),
  service({
    id: "nimc-nin-validation",
    name: "NIN Validation",
    category: "nimc",
    description: "Validate a NIN record with NIMC.",
    costPrice: 1000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "nimc.ninValidation",
    nimc: true,
    inputs: [NIN_FIELD],
    bulk: getBulkServiceDefinition("nimc-nin-validation"),
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),
  service({
    id: "nimc-mod-validation",
    name: "Mod Validation",
    category: "nimc",
    description: "Validate a NIN modification record.",
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    providerKey: "nimc.modValidation",
    nimc: true,
    inputs: [NIN_FIELD, MOD_NUMBER_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),
  service({
    id: "nimc-ipe-clearance",
    name: "IPE Clearance",
    category: "nimc",
    description: "Request IPE clearance for a NIN record.",
    costPrice: 3000,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    providerKey: "nimc.ipeClearance",
    nimc: true,
    inputs: [NIN_FIELD],
    bulk: getBulkServiceDefinition("nimc-ipe-clearance"),
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
  }),

  service({
    id: "wallet",
    name: "Wallet",
    category: "account",
    description: "Fund your wallet and view your balance.",
    costPrice: 0,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    providerKey: "account",
    requestable: false,
    adminChecklist: ACCOUNT_CHECKLIST,
    failureReasons: ACCOUNT_FAILURE_REASONS,
  }),
  service({
    id: "history",
    name: "History",
    category: "account",
    description: "View service history.",
    costPrice: 0,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    providerKey: "account",
    requestable: false,
    adminChecklist: ACCOUNT_CHECKLIST,
    failureReasons: ACCOUNT_FAILURE_REASONS,
  }),
  service({
    id: "team-management",
    name: "Team Management",
    category: "account",
    description: "Manage staff accounts and access.",
    costPrice: 0,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    providerKey: "account",
    requiredRoles: STAFF_ROLES,
    requestable: false,
    adminChecklist: ACCOUNT_CHECKLIST,
    failureReasons: ACCOUNT_FAILURE_REASONS,
  }),
  service({
    id: "feedback",
    name: "Feedback",
    category: "account",
    description: "Share suggestions or report a complaint.",
    costPrice: 0,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    providerKey: "account",
    requestable: false,
    adminChecklist: ACCOUNT_CHECKLIST,
    failureReasons: ACCOUNT_FAILURE_REASONS,
  }),
];

export const getServiceById = (serviceId) =>
  services.find((entry) => entry.id === serviceId) || null;

export const isNimcService = (entry) => entry?.category === "nimc" || Boolean(entry?.nimc);

/**
 * A service is enabled when its catalogue flag is on and, for NIMC services,
 * its id appears in the server's ENABLED_NIMC_SERVICES allowlist. The list may
 * be passed as an array (normal config) or a Set; `true` is supported for
 * backwards-compatible internal callers that explicitly mean "all NIMC".
 */
export const isServiceEnabled = (entry, enabledNimcServices = []) => {
  if (!entry?.enabled) return false;
  if (!isNimcService(entry)) return true;
  if (enabledNimcServices === true) return true;
  if (enabledNimcServices instanceof Set) {
    return enabledNimcServices.has(entry.id);
  }
  return (
    Array.isArray(enabledNimcServices) &&
    enabledNimcServices.includes(entry.id)
  );
};

export const defaultCatalogue = {
  services,
  getServiceById,
  isNimcService,
  isServiceEnabled,
};
