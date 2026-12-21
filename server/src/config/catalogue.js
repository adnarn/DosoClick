import {
  AUTO_SERVICE_IDS,
  getServiceFulfilment,
  isAutoService,
} from "../../../shared/serviceFulfilment.mjs";

export {
  AUTO_SERVICE_IDS,
  getServiceFulfilment,
  isAutoService,
};

export const ROLES = ["user", "staff", "admin"];
export const ALL_ROLES = ROLES;
export const STAFF_ROLES = ["staff", "admin"];

const NIN_FIELD = {
  name: "nin",
  label: "NIN",
  validation: "nin",
  sensitive: true,
  required: true,
};

const BVN_FIELD = {
  name: "bvn",
  label: "BVN",
  validation: "bvn",
  sensitive: true,
  required: true,
};

const PHONE_FIELD = {
  name: "phone",
  label: "Phone number",
  validation: "phone",
  sensitive: true,
  required: true,
};

const EXAM_NUMBER_FIELD = {
  name: "examNumber",
  label: "Exam number",
  validation: "examNumber",
  required: true,
};

const REGISTRATION_NUMBER_FIELD = {
  name: "registrationNumber",
  label: "Registration number",
  validation: "examNumber",
  required: true,
};

const YEAR_FIELD = {
  name: "year",
  label: "Exam year",
  validation: "year",
  required: true,
};

const TOKEN_FIELD = {
  name: "verificationCode",
  label: "Verification code",
  validation: "token",
  required: true,
};

const FIRST_NAME_FIELD = {
  name: "firstName",
  label: "First name",
  validation: "name",
  required: true,
};

const LAST_NAME_FIELD = {
  name: "lastName",
  label: "Last name",
  validation: "name",
  required: true,
};

const DATE_OF_BIRTH_FIELD = {
  name: "dateOfBirth",
  label: "Date of birth",
  validation: "dob",
  required: true,
};

const MOD_NUMBER_FIELD = {
  name: "modNumber",
  label: "MOD number",
  validation: "token",
  required: true,
};

const NETWORK_FIELD = {
  name: "network",
  label: "Network",
  validation: "choice",
  options: ["MTN", "Airtel", "Glo", "9mobile"],
  required: true,
};

const BUNDLE_FIELD = {
  name: "bundle",
  label: "Data bundle",
  validation: "choice",
  options: ["500MB", "1GB", "2GB", "5GB", "10GB"],
  required: true,
};

const service = (definition) => ({
  currency: "NGN",
  enabled: true,
  nimc: false,
  requestable: true,
  requiredRoles: ALL_ROLES,
  inputs: [],
  ...definition,
  // Inverted default: manual unless the id is in AUTO_SERVICE_IDS.
  fulfilment: getServiceFulfilment(definition.id),
  manual: !isAutoService(definition.id),
});

/**
 * Server-side authoritative catalogue. Prices, enabled state, roles, and
 * input schemas are always read from here, never from client payloads.
 */
export const services = [
  service({
    id: "nin-verification",
    name: "NIN Verification",
    category: "identity",
    description: "Verify a National Identity Number (NIN).",
    price: 1000,
    providerKey: "identity.nin",
    inputs: [NIN_FIELD],
  }),
  service({
    id: "bvn-verification",
    name: "BVN Verification",
    category: "identity",
    description: "Verify a Bank Verification Number (BVN).",
    price: 1500,
    providerKey: "identity.bvn",
    inputs: [BVN_FIELD],
  }),
  service({
    id: "phone-verification",
    name: "Phone Number Verification",
    category: "identity",
    description: "Verify a phone number and its owner.",
    price: 500,
    providerKey: "identity.phone",
    inputs: [PHONE_FIELD],
  }),

  service({
    id: "waec-result-check",
    name: "Result Check",
    category: "waec",
    description: "Check WAEC examination results.",
    price: 1500,
    providerKey: "waec.result",
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
  }),
  service({
    id: "waec-verification",
    name: "Verification",
    category: "waec",
    description: "Verify a WAEC result certificate.",
    price: 2500,
    providerKey: "waec.verification",
    inputs: [
      EXAM_NUMBER_FIELD,
      YEAR_FIELD,
      {
        name: "candidateName",
        label: "Candidate name",
        validation: "name",
        required: true,
      },
    ],
  }),

  service({
    id: "neco-result-check",
    name: "Result Check",
    category: "neco",
    description: "Check NECO examination results.",
    price: 1500,
    providerKey: "neco.result",
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
  }),
  service({
    id: "neco-everification-token",
    name: "e-Verification Token",
    category: "neco",
    description: "Request or verify an NECO e-verification token.",
    price: 2500,
    providerKey: "neco.token",
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
  }),

  service({
    id: "nbais-result-check",
    name: "Result Check",
    category: "nbais",
    description: "Check NBAIS examination results.",
    price: 1500,
    providerKey: "nbais.result",
    inputs: [EXAM_NUMBER_FIELD, YEAR_FIELD],
  }),

  service({
    id: "jamb-admission-status",
    name: "Admission Status",
    category: "jamb",
    description: "Check JAMB admission status.",
    price: 1200,
    providerKey: "jamb.admission",
    inputs: [REGISTRATION_NUMBER_FIELD, YEAR_FIELD],
  }),
  service({
    id: "jamb-admission-letter",
    name: "Admission Letter",
    category: "jamb",
    description: "Retrieve a JAMB admission letter.",
    price: 2000,
    providerKey: "jamb.letter",
    inputs: [REGISTRATION_NUMBER_FIELD, YEAR_FIELD],
  }),
  service({
    id: "jamb-original-result",
    name: "Original Result",
    category: "jamb",
    description: "Retrieve the original JAMB result.",
    price: 1500,
    providerKey: "jamb.result",
    inputs: [REGISTRATION_NUMBER_FIELD, YEAR_FIELD],
  }),
  service({
    id: "jamb-upload-verification-code",
    name: "Upload with Verification Code",
    category: "jamb",
    description: "Upload an O'Level result using a verification code.",
    price: 2500,
    providerKey: "jamb.upload",
    inputs: [REGISTRATION_NUMBER_FIELD, TOKEN_FIELD],
  }),

  service({
    id: "nysc-services",
    name: "NYSC Services",
    category: "nysc",
    description: "NYSC services are coming soon.",
    price: 0,
    providerKey: "nysc.placeholder",
    requestable: false,
    placeholder: true,
  }),

  service({
    id: "data-services",
    name: "Data Services",
    category: "data",
    description: "Buy affordable data bundles for any network.",
    price: 1500,
    providerKey: "data.services",
    inputs: [PHONE_FIELD, NETWORK_FIELD, BUNDLE_FIELD],
  }),

  service({
    id: "nimc-nin-personalization",
    name: "NIN Personalization",
    category: "nimc",
    description: "Request NIN personalization for a citizen.",
    price: 5000,
    providerKey: "nimc.personalization",
    nimc: true,
    inputs: [
      NIN_FIELD,
      FIRST_NAME_FIELD,
      LAST_NAME_FIELD,
      DATE_OF_BIRTH_FIELD,
    ],
  }),
  service({
    id: "nimc-nin-validation",
    name: "NIN Validation",
    category: "nimc",
    description: "Validate a NIN record with NIMC.",
    price: 1000,
    providerKey: "nimc.ninValidation",
    nimc: true,
    inputs: [NIN_FIELD],
  }),
  service({
    id: "nimc-mod-validation",
    name: "Mod Validation",
    category: "nimc",
    description: "Validate a NIN modification record.",
    price: 1500,
    providerKey: "nimc.modValidation",
    nimc: true,
    inputs: [NIN_FIELD, MOD_NUMBER_FIELD],
  }),
  service({
    id: "nimc-ipe-clearance",
    name: "IPE Clearance",
    category: "nimc",
    description: "Request IPE clearance for a NIN record.",
    price: 3000,
    providerKey: "nimc.ipeClearance",
    nimc: true,
    inputs: [NIN_FIELD],
  }),

  service({
    id: "wallet",
    name: "Wallet",
    category: "account",
    description: "Fund your wallet and view your balance.",
    price: 0,
    providerKey: "account",
    requestable: false,
  }),
  service({
    id: "history",
    name: "History",
    category: "account",
    description: "View service history.",
    price: 0,
    providerKey: "account",
    requestable: false,
  }),
  service({
    id: "team-management",
    name: "Team Management",
    category: "account",
    description: "Manage staff accounts and access.",
    price: 0,
    providerKey: "account",
    requiredRoles: STAFF_ROLES,
    requestable: false,
  }),
  service({
    id: "feedback",
    name: "Feedback",
    category: "account",
    description: "Share suggestions or report a complaint.",
    price: 0,
    providerKey: "account",
    requestable: false,
  }),
];

export const getServiceById = (serviceId) =>
  services.find((entry) => entry.id === serviceId) || null;

export const isNimcService = (entry) => entry?.category === "nimc" || Boolean(entry?.nimc);

export const isServiceEnabled = (entry, enableNimcServices = false) => {
  if (!entry?.enabled) return false;
  if (isNimcService(entry) && !enableNimcServices) return false;
  return true;
};

export const defaultCatalogue = {
  services,
  getServiceById,
  isNimcService,
  isServiceEnabled,
};
