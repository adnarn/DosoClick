import {
  Award,
  BadgeCheck,
  BookOpen,
  Building2,
  ClipboardCheck,
  Database,
  FileCheck,
  FileSearch,
  FileText,
  Fingerprint,
  Globe,
  GraduationCap,
  History,
  IdCard,
  KeyRound,
  Landmark,
  ListChecks,
  MessageSquare,
  Phone,
  ScanLine,
  ShieldCheck,
  Upload,
  Users,
  Wallet,
} from "lucide-react";

import {
  AUTO_SERVICE_IDS,
  getServiceFulfilment,
  isAutoService,
} from "../../../shared/serviceFulfilment.mjs";
import { getBulkServiceDefinition } from "../../../shared/bulkServices.mjs";

export {
  AUTO_SERVICE_IDS,
  getBulkServiceDefinition,
  getServiceFulfilment,
  isAutoService,
};

/**
 * Single source of truth for the DosaClick service catalogue.
 *
 * The sidebar, dashboard quick actions, route table and sidebar search all
 * read from `categories` and `services`. To add a new generic service, add a
 * single entry to `services` with its form schema (`inputs`) and a provider key
 * registered in `src/services/providers/index.js`.
 */

export const ALL_ROLES = ["user", "staff", "admin"];
export const TEAM_ROLES = ["staff", "admin"];

export const NIMC_CATEGORY_ID = "nimc";
export const NIMC_DISABLED_REASON = "Requires NIMC licence";

export const categories = [
  {
    id: "identity",
    label: "Verification",
    icon: ShieldCheck,
    subgroups: [
      { id: "nin-verification", label: "NIN Verification", icon: IdCard },
      {
        id: "phone-verification",
        label: "Phone Number Verification",
        icon: Phone,
      },
      { id: "bvn-verification", label: "BVN Verification", icon: Landmark },
    ],
  },
  { id: "waec", label: "WAEC", icon: GraduationCap },
  { id: "neco", label: "NECO", icon: BookOpen },
  { id: "nbais", label: "NBAIS", icon: Award },
  { id: "jamb", label: "JAMB", icon: ClipboardCheck },
  { id: "nysc", label: "NYSC", icon: Globe },
  { id: "data", label: "Data", icon: Database },
  {
    id: NIMC_CATEGORY_ID,
    label: "NIMC Services",
    icon: Fingerprint,
  },
  { id: "account", label: "Account", icon: Wallet },
];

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

const serviceDefinitions = [
  // Verification
  {
    id: "nin-verification",
    category: "identity",
    subgroup: "NIN Verification",
    name: "NIN Verification V1",
    description: "Verify a National Identity Number (NIN).",
    route: "/verification/nin",
    icon: IdCard,
    costPrice: 1000,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    inputs: [NIN_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "identity.nin",
    enabled: true,
  },
  {
    id: "nin-verification-v2",
    category: "identity",
    subgroup: "NIN Verification",
    name: "NIN Verification V2",
    description: "Verify a National Identity Number (NIN) — provider V2.",
    route: "/verification/nin-v2",
    icon: IdCard,
    costPrice: 1200,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    inputs: [NIN_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "identity.nin.v2",
    enabled: false,
    badge: "Coming soon",
  },
  {
    id: "nin-verification-v3",
    category: "identity",
    subgroup: "NIN Verification",
    name: "NIN Verification V3",
    description: "Verify a National Identity Number (NIN) — provider V3.",
    route: "/verification/nin-v3",
    icon: IdCard,
    costPrice: 1500,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    inputs: [NIN_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "identity.nin.v3",
    enabled: false,
    badge: "Coming soon",
  },
  {
    id: "phone-verification",
    category: "identity",
    subgroup: "Phone Number Verification",
    name: "Phone Number Verification V1",
    description: "Verify a phone number and its owner.",
    route: "/verification/phone",
    icon: Phone,
    costPrice: 500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [PHONE_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "identity.phone",
    enabled: true,
  },
  {
    id: "phone-verification-v2",
    category: "identity",
    subgroup: "Phone Number Verification",
    name: "Phone Number Verification V2",
    description: "Verify a phone number and its owner — provider V2.",
    route: "/verification/phone-v2",
    icon: Phone,
    costPrice: 600,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [PHONE_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "identity.phone.v2",
    enabled: false,
    badge: "Coming soon",
  },
  {
    id: "phone-verification-v3",
    category: "identity",
    subgroup: "Phone Number Verification",
    name: "Phone Number Verification V3",
    description: "Verify a phone number and its owner — provider V3.",
    route: "/verification/phone-v3",
    icon: Phone,
    costPrice: 700,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [PHONE_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "identity.phone.v3",
    enabled: false,
    badge: "Coming soon",
  },
  {
    id: "bvn-verification",
    category: "identity",
    subgroup: "BVN Verification",
    name: "BVN Verification V1",
    description: "Verify a Bank Verification Number (BVN).",
    route: "/verification/bvn",
    icon: Landmark,
    costPrice: 1500,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    inputs: [BVN_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "identity.bvn",
    enabled: true,
  },
  {
    id: "bvn-retrieval-by-phone",
    category: "identity",
    subgroup: "BVN Verification",
    name: "BVN Retrieval by Phone Number",
    description:
      "Retrieve a Bank Verification Number (BVN) using a registered phone number.",
    route: "/verification/bvn-retrieval-by-phone",
    icon: Landmark,
    costPrice: 2000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [PHONE_FIELD],
    adminChecklist: AUTO_CHECKLIST,
    failureReasons: AUTO_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "identity.bvn.retrievalByPhone",
    enabled: false,
    badge: "Coming soon",
  },

  // WAEC
  {
    id: "waec-checker-pin",
    resultType: "pin",
    category: "waec",
    name: "Checker PIN",
    description: "Buy a WAEC result checker PIN.",
    route: "/waec/checker-pin",
    icon: KeyRound,
    costPrice: 3500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    inputs: [DELIVERY_EMAIL_FIELD, DELIVERY_PHONE_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "waec.pin",
    enabled: true,
  },
  {
    id: "waec-result-check",
    category: "waec",
    name: "Result Check",
    description: "Check WAEC examination results.",
    route: "/waec/result-check",
    icon: FileSearch,
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [EXAM_NUMBER_10_FIELD, EXAM_YEAR_FIELD, WAEC_EXAM_TYPE_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "waec.result",
    enabled: true,
  },
  {
    id: "waec-verification-pin",
    resultType: "pin",
    category: "waec",
    name: "Verification PIN",
    description: "Buy a WAEC verification PIN.",
    route: "/waec/verification-pin",
    icon: KeyRound,
    costPrice: 5000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    inputs: [DELIVERY_EMAIL_FIELD, DELIVERY_PHONE_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "waec.verificationPin",
    enabled: true,
  },
  {
    id: "waec-verification",
    category: "waec",
    name: "Verification",
    description: "Verify a WAEC result certificate.",
    route: "/waec/verification",
    icon: BadgeCheck,
    costPrice: 2500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [EXAM_NUMBER_10_FIELD, EXAM_YEAR_FIELD, WAEC_EXAM_TYPE_FIELD],
    adminChecklist: VERIFICATION_CHECKLIST,
    failureReasons: VERIFICATION_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "waec.verification",
    enabled: true,
  },

  // NECO
  {
    id: "neco-token",
    resultType: "pin",
    category: "neco",
    name: "Token",
    description: "Buy a NECO token.",
    route: "/neco/token",
    icon: KeyRound,
    costPrice: 3000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    inputs: [DELIVERY_EMAIL_FIELD, DELIVERY_PHONE_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "neco.pin",
    enabled: true,
  },
  {
    id: "neco-result-check",
    category: "neco",
    name: "Result Check",
    description: "Check NECO examination results.",
    route: "/neco/result-check",
    icon: FileSearch,
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [REG_NUMBER_FIELD, EXAM_YEAR_FIELD, NECO_EXAM_TYPE_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "neco.result",
    enabled: true,
  },
  {
    id: "neco-everify-pin",
    resultType: "pin",
    category: "neco",
    name: "e-Verify PIN",
    description: "Buy a NECO e-verify PIN.",
    route: "/neco/everify-pin",
    icon: KeyRound,
    costPrice: 4500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    inputs: [DELIVERY_EMAIL_FIELD, DELIVERY_PHONE_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "neco.everifyPin",
    enabled: true,
  },
  {
    id: "neco-everification-token",
    category: "neco",
    name: "e-Verification Token",
    description: "Request or verify an NECO e-verification token.",
    route: "/neco/e-verification-token",
    icon: KeyRound,
    costPrice: 2500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
    adminChecklist: PIN_CHECKLIST,
    failureReasons: PIN_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "neco.token",
    enabled: true,
    badge: "New",
  },

  // NBAIS
  {
    id: "nbais-result-check",
    category: "nbais",
    name: "Result Check",
    description: "Check NBAIS examination results.",
    route: "/nbais/result-check",
    icon: FileSearch,
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [EXAM_NUMBER_FIELD, EXAM_YEAR_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "nbais.result",
    enabled: true,
  },

  // JAMB
  {
    id: "jamb-admission-status",
    category: "jamb",
    name: "Admission Status",
    description: "Check JAMB admission status.",
    route: "/jamb/admission-status",
    icon: ClipboardCheck,
    costPrice: 1200,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [REG_NUMBER_FIELD, PHONE_FIELD, EMAIL_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "jamb.admission",
    enabled: true,
  },
  {
    id: "jamb-admission-letter",
    category: "jamb",
    name: "Admission Letter",
    description: "Retrieve a JAMB admission letter.",
    route: "/jamb/admission-letter",
    icon: FileText,
    costPrice: 2000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [REG_NUMBER_FIELD, PHONE_FIELD, EMAIL_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "jamb.letter",
    enabled: true,
  },
  {
    id: "jamb-original-result",
    category: "jamb",
    name: "Original Result",
    description: "Retrieve the original JAMB result.",
    route: "/jamb/original-result",
    icon: FileCheck,
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [REG_NUMBER_FIELD, PHONE_FIELD, EMAIL_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "jamb.result",
    enabled: true,
  },
  {
    id: "jamb-olevel-upload",
    category: "jamb",
    name: "O'Level Upload",
    description: "Upload an O'Level result on the JAMB portal.",
    route: "/jamb/olevel-upload",
    icon: Upload,
    costPrice: 2500,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    inputs: [REG_NUMBER_FIELD, PHONE_FIELD, VERIFICATION_CODE_FIELD],
    adminChecklist: UPLOAD_CHECKLIST,
    failureReasons: UPLOAD_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "jamb.olevelUpload",
    enabled: true,
  },
  {
    id: "jamb-upload-verification-code",
    category: "jamb",
    name: "Upload with Verification Code",
    description: "Upload an O'Level result using a verification code.",
    route: "/jamb/upload-verification-code",
    icon: Upload,
    costPrice: 2500,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    inputs: [REGISTRATION_NUMBER_FIELD, TOKEN_FIELD],
    adminChecklist: UPLOAD_CHECKLIST,
    failureReasons: UPLOAD_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "jamb.upload",
    enabled: true,
    badge: "New",
  },

  // NYSC
  {
    id: "nysc-services",
    category: "nysc",
    name: "NYSC Services",
    description: "Request NYSC call-up or exclusion letters.",
    route: "/nysc/services",
    icon: Globe,
    costPrice: 2500,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    inputs: [SERVICE_TYPE_FIELD, IDENTIFIER_FIELD, EMAIL_FIELD],
    adminChecklist: NYSC_CHECKLIST,
    failureReasons: NYSC_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "nysc.services",
    enabled: true,
  },

  // Data
  {
    id: "data-services",
    category: "data",
    name: "Data Services",
    description: "Buy affordable data bundles for any network.",
    route: "/data-services",
    icon: Database,
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "Buy PIN",
    inputs: [PHONE_FIELD, NETWORK_FIELD, BUNDLE_FIELD],
    adminChecklist: DATA_CHECKLIST,
    failureReasons: DATA_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "data.services",
    enabled: true,
  },

  // NIMC services are locked unless the server enables each service
  // individually via ENABLED_NIMC_SERVICES.
  {
    id: "nimc-nin-personalization",
    category: NIMC_CATEGORY_ID,
    name: "NIN Personalization",
    description:
      "Request NIN personalization for one or many tracking IDs and download official slips.",
    route: "/nimc/nin-personalization",
    icon: Fingerprint,
    costPrice: 5000,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    inputs: [
      NIN_FIELD,
      FIRST_NAME_FIELD,
      LAST_NAME_FIELD,
      DATE_OF_BIRTH_FIELD,
    ],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "nimc.personalization",
    enabled: true,
    page: "bulk-jobs",
    // Defaults only; the server's /services response is authoritative.
    bulk: getBulkServiceDefinition("nimc-nin-personalization"),
  },
  {
    id: "nimc-nin-validation",
    category: NIMC_CATEGORY_ID,
    name: "NIN Validation",
    description: "Validate a NIN record with NIMC.",
    route: "/nimc/nin-validation",
    icon: ScanLine,
    costPrice: 1000,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [NIN_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "nimc.ninValidation",
    enabled: true,
    page: "bulk-jobs",
    bulk: getBulkServiceDefinition("nimc-nin-validation"),
  },
  {
    id: "nimc-mod-validation",
    category: NIMC_CATEGORY_ID,
    name: "Mod Validation",
    description: "Validate a NIN modification record.",
    route: "/nimc/mod-validation",
    icon: ListChecks,
    costPrice: 1500,
    turnaroundText: "Within 24 hours",
    sidebarGroup: "We do it",
    inputs: [NIN_FIELD, MOD_NUMBER_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "nimc.modValidation",
    enabled: true,
  },
  {
    id: "nimc-ipe-clearance",
    category: NIMC_CATEGORY_ID,
    name: "IPE Clearance",
    description: "Request IPE clearance for a NIN record.",
    route: "/nimc/ipe-clearance",
    icon: Building2,
    costPrice: 3000,
    turnaroundText: "Within 1-3 business days",
    sidebarGroup: "We do it",
    inputs: [NIN_FIELD],
    adminChecklist: RESULT_CHECK_CHECKLIST,
    failureReasons: RESULT_CHECK_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "nimc.ipeClearance",
    enabled: true,
    page: "bulk-jobs",
    bulk: getBulkServiceDefinition("nimc-ipe-clearance"),
  },

  // Account
  {
    id: "wallet",
    category: "account",
    name: "Wallet",
    description: "Fund your wallet and view your balance.",
    route: "/wallet",
    icon: Wallet,
    costPrice: 0,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    inputs: [],
    adminChecklist: ACCOUNT_CHECKLIST,
    failureReasons: ACCOUNT_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "account",
    enabled: true,
    page: "wallet",
  },
  {
    id: "history",
    category: "account",
    name: "History",
    description: "View service history.",
    route: "/history",
    icon: History,
    costPrice: 0,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    inputs: [],
    adminChecklist: ACCOUNT_CHECKLIST,
    failureReasons: ACCOUNT_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "account",
    enabled: true,
    page: "history",
  },
  {
    id: "team-management",
    category: "account",
    name: "Team Management",
    description: "Manage staff accounts and access.",
    route: "/team",
    icon: Users,
    costPrice: 0,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    inputs: [],
    adminChecklist: ACCOUNT_CHECKLIST,
    failureReasons: ACCOUNT_FAILURE_REASONS,
    requiredRole: TEAM_ROLES,
    providerKey: "account",
    enabled: true,
    page: "team",
  },
  {
    id: "feedback",
    category: "account",
    name: "Feedback",
    description: "Share suggestions or report a complaint.",
    route: "/feedback",
    icon: MessageSquare,
    costPrice: 0,
    turnaroundText: "Instant",
    sidebarGroup: "We do it",
    inputs: [],
    adminChecklist: ACCOUNT_CHECKLIST,
    failureReasons: ACCOUNT_FAILURE_REASONS,
    requiredRole: "all",
    providerKey: "account",
    enabled: true,
    page: "feedback",
  },
];

// Derive fulfilment from the shared allowlist: auto only for AUTO_SERVICE_IDS,
// manual for every other service.
export const services = serviceDefinitions.map((service) => ({
  ...service,
  priceMock: service.costPrice,
  fulfilment: getServiceFulfilment(service.id),
  manual: !isAutoService(service.id),
}));

const SERVICE_BY_ID = new Map(services.map((service) => [service.id, service]));
const CATEGORY_BY_ID = new Map(
  categories.map((category) => [category.id, category]),
);

export const isNimcService = (service) =>
  service?.category === NIMC_CATEGORY_ID;

const resolveAvailabilityMap = (availability) => {
  if (!availability) return null;
  if (availability.services && typeof availability.services === "object") {
    return availability.services;
  }
  return availability;
};

export const getServiceAvailabilityEntry = (service, availability) => {
  const id = typeof service === "string" ? service : service?.id;
  if (!id) return null;
  const map = resolveAvailabilityMap(availability);
  return map?.[id] || null;
};

/**
 * NIMC services are enabled only when the server lists that exact service.
 * Without loaded server availability (or when the server reports it disabled)
 * the service stays locked. Non-NIMC services keep their catalogue flag.
 */
export const isNimcEnabled = (service, availability) => {
  if (!service) return false;
  const entry = getServiceAvailabilityEntry(service, availability);
  return Boolean(entry?.enabled);
};

export const isServiceAvailable = (service, availability) => {
  if (!service?.enabled) return false;
  if (!isNimcService(service)) return true;
  return isNimcEnabled(service, availability);
};

export const getDisabledReason = (service, availability) => {
  if (!service) return "Disabled";
  if (isNimcService(service)) {
    const entry = getServiceAvailabilityEntry(service, availability);
    if (!entry?.enabled) {
      return entry?.disabledReason || NIMC_DISABLED_REASON;
    }
  }
  if (!service.enabled) return service.badge || "Disabled";
  return "";
};

export const getRequiredRoles = (requiredRole) => {
  if (!requiredRole || requiredRole === "all") return ALL_ROLES;
  if (Array.isArray(requiredRole)) return requiredRole;
  return [requiredRole];
};

export const getAllowedRoles = (service) =>
  getRequiredRoles(service?.requiredRole);

export const canAccessService = (service, user) => {
  if (!service || !user) return false;
  return getRequiredRoles(service.requiredRole).includes(user.role);
};

export const filterServicesForUser = (list, user) =>
  (list || []).filter((service) => canAccessService(service, user));

export const getCategoryById = (id) => CATEGORY_BY_ID.get(id) || null;

export const getServiceById = (id) => SERVICE_BY_ID.get(id) || null;

export const getServiceByRoute = (pathname) =>
  services.find((service) => service.route === pathname) ||
  services.find(
    (service) =>
      pathname === `${service.route}/` ||
      pathname.startsWith(`${service.route}/`),
  ) ||
  null;
