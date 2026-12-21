import {
  Award,
  BadgeCheck,
  BookOpen,
  Building2,
  ClipboardCheck,
  CreditCard,
  Database,
  FileCheck,
  FileSearch,
  FileText,
  Fingerprint,
  Globe,
  GraduationCap,
  History,
  KeyRound,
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

export { AUTO_SERVICE_IDS, getServiceFulfilment, isAutoService };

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
  { id: "identity", label: "Identity Verification", icon: ShieldCheck },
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
    flag: "VITE_ENABLE_NIMC_SERVICES",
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
  validation: "phone",
  required: true,
};

const EXAM_NUMBER_FIELD = {
  name: "examNumber",
  label: "Exam number",
  placeholder: "e.g. 1234567890",
  autoComplete: "off",
  validation: "examNumber",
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

const TOKEN_FIELD = {
  name: "verificationCode",
  label: "Verification code",
  placeholder: "Enter verification code",
  autoComplete: "off",
  validation: "token",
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

const serviceDefinitions = [
  // Identity Verification
  {
    id: "nin-verification",
    category: "identity",
    name: "NIN Verification",
    description: "Verify a NIN by NIN.",
    route: "/verification/nin",
    icon: ShieldCheck,
    priceMock: 1000,
    inputs: [NIN_FIELD],
    requiredRole: "all",
    providerKey: "identity.nin",
    enabled: true,
  },
  {
    id: "bvn-verification",
    category: "identity",
    name: "BVN Verification",
    description: "Verify a Bank Verification Number (BVN).",
    route: "/verification/bvn",
    icon: CreditCard,
    priceMock: 1500,
    inputs: [BVN_FIELD],
    requiredRole: "all",
    providerKey: "identity.bvn",
    enabled: true,
  },
  {
    id: "phone-verification",
    category: "identity",
    name: "Phone Number Verification",
    description: "Verify a NIN by Phone Number.",
    route: "/verification/phone",
    icon: Phone,
    priceMock: 500,
    inputs: [PHONE_FIELD],
    requiredRole: "all",
    providerKey: "identity.phone",
    enabled: true,
  },

  // WAEC
  {
    id: "waec-result-check",
    category: "waec",
    name: "Result Check",
    description: "Check WAEC examination results.",
    route: "/waec/result-check",
    icon: FileSearch,
    priceMock: 1500,
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
    requiredRole: "all",
    providerKey: "waec.result",
    enabled: true,
  },
  {
    id: "waec-verification",
    category: "waec",
    name: "Verification",
    description: "Verify a WAEC result certificate.",
    route: "/waec/verification",
    icon: BadgeCheck,
    priceMock: 2500,
    inputs: [
      EXAM_NUMBER_FIELD,
      YEAR_FIELD,
      {
        name: "candidateName",
        label: "Candidate name",
        placeholder: "Enter candidate name",
        autoComplete: "off",
        validation: "name",
        required: true,
      },
    ],
    requiredRole: "all",
    providerKey: "waec.verification",
    enabled: true,
  },

  // NECO
  {
    id: "neco-result-check",
    category: "neco",
    name: "Result Check",
    description: "Check NECO examination results.",
    route: "/neco/result-check",
    icon: FileSearch,
    priceMock: 1500,
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
    requiredRole: "all",
    providerKey: "neco.result",
    enabled: true,
  },
  {
    id: "neco-everification-token",
    category: "neco",
    name: "e-Verification Token",
    description: "Request or verify an NECO e-verification pin.",
    route: "/neco/e-verification-token",
    icon: KeyRound,
    priceMock: 2500,
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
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
    priceMock: 1500,
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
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
    priceMock: 1200,
    inputs: [REGISTRATION_NUMBER_FIELD, YEAR_FIELD],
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
    priceMock: 2000,
    inputs: [REGISTRATION_NUMBER_FIELD, YEAR_FIELD],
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
    priceMock: 1500,
    inputs: [REGISTRATION_NUMBER_FIELD, YEAR_FIELD],
    requiredRole: "all",
    providerKey: "jamb.result",
    enabled: true,
  },
  {
    id: "jamb-upload-verification-code",
    category: "jamb",
    name: "Upload with Verification Code",
    description: "Upload an O'Level result using a verification code.",
    route: "/jamb/upload-verification-code",
    icon: Upload,
    priceMock: 2500,
    inputs: [REGISTRATION_NUMBER_FIELD, TOKEN_FIELD],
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
    description: "NYSC services are coming soon.",
    route: "/nysc/services",
    icon: Globe,
    priceMock: 0,
    inputs: [],
    requiredRole: "all",
    providerKey: "nysc.placeholder",
    enabled: true,
    placeholder: true,
  },

  // Data
  {
    id: "data-services",
    category: "data",
    name: "Data Services",
    description: "Buy affordable data bundles for any network.",
    route: "/data-services",
    icon: Database,
    priceMock: 1500,
    inputs: [PHONE_FIELD, NETWORK_FIELD, BUNDLE_FIELD],
    requiredRole: "all",
    providerKey: "data.services",
    enabled: true,
  },

  // NIMC Services (gated by VITE_ENABLE_NIMC_SERVICES)
  {
    id: "nimc-nin-personalization",
    category: NIMC_CATEGORY_ID,
    name: "NIN Personalization",
    description: "Request NIN personalization for a citizen.",
    route: "/nimc/nin-personalization",
    icon: Fingerprint,
    priceMock: 5000,
    inputs: [
      NIN_FIELD,
      FIRST_NAME_FIELD,
      LAST_NAME_FIELD,
      DATE_OF_BIRTH_FIELD,
    ],
    requiredRole: "all",
    providerKey: "nimc.personalization",
    enabled: true,
  },
  {
    id: "nimc-nin-validation",
    category: NIMC_CATEGORY_ID,
    name: "NIN Validation",
    description: "Validate a NIN record with NIMC.",
    route: "/nimc/nin-validation",
    icon: ScanLine,
    priceMock: 1000,
    inputs: [NIN_FIELD],
    requiredRole: "all",
    providerKey: "nimc.ninValidation",
    enabled: true,
  },
  {
    id: "nimc-mod-validation",
    category: NIMC_CATEGORY_ID,
    name: "Mod Validation",
    description: "Validate a NIN modification record.",
    route: "/nimc/mod-validation",
    icon: ListChecks,
    priceMock: 1500,
    inputs: [NIN_FIELD, MOD_NUMBER_FIELD],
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
    priceMock: 3000,
    inputs: [NIN_FIELD],
    requiredRole: "all",
    providerKey: "nimc.ipeClearance",
    enabled: true,
  },

  // Account
  {
    id: "wallet",
    category: "account",
    name: "Wallet",
    description: "Fund your wallet and view your balance.",
    route: "/wallet",
    icon: Wallet,
    priceMock: 0,
    inputs: [],
    requiredRole: "all",
    providerKey: "account",
    enabled: true,
    page: "wallet",
  },
  {
    id: "history",
    category: "account",
    name: "History",
    description: "Re-download past jobs and view service history.",
    route: "/history",
    icon: History,
    priceMock: 0,
    inputs: [],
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
    priceMock: 0,
    inputs: [],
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
    priceMock: 0,
    inputs: [],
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
  fulfilment: getServiceFulfilment(service.id),
  manual: !isAutoService(service.id),
}));

const SERVICE_BY_ID = new Map(services.map((service) => [service.id, service]));
const CATEGORY_BY_ID = new Map(
  categories.map((category) => [category.id, category]),
);

/**
 * NIMC services are disabled unless VITE_ENABLE_NIMC_SERVICES is "true".
 * Read dynamically so tests can toggle the flag with vi.stubEnv.
 */
export const isNimcEnabled = () => {
  const raw = import.meta.env?.VITE_ENABLE_NIMC_SERVICES;
  return String(raw ?? "false")
    .trim()
    .toLowerCase() === "true";
};

export const isNimcService = (service) =>
  service?.category === NIMC_CATEGORY_ID;

export const isServiceAvailable = (service) =>
  Boolean(service?.enabled) &&
  (!isNimcService(service) || isNimcEnabled());

export const getDisabledReason = (service) => {
  if (!service) return "Disabled";
  if (isNimcService(service) && !isNimcEnabled()) {
    return NIMC_DISABLED_REASON;
  }
  if (!service.enabled) return "Disabled";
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
