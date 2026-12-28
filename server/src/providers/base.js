export const PROVIDER_METHODS = [
  "verifyNin",
  "verifyBvn",
  "verifyPhone",
  "checkResult",
  "verifyCertificate",
  "verifyToken",
  "checkAdmissionStatus",
  "getAdmissionLetter",
  "uploadResult",
  "purchaseData",
  "ninPersonalization",
  "ninValidation",
  "modValidation",
  "ipeClearance",
  "placeholder",
];

export const PROVIDER_ACTIONS = {
  "identity.nin": "verifyNin",
  "identity.nin.v2": "verifyNin",
  "identity.nin.v3": "verifyNin",
  "identity.bvn": "verifyBvn",
  "identity.bvn.retrievalByPhone": "verifyBvn",
  "identity.phone": "verifyPhone",
  "identity.phone.v2": "verifyPhone",
  "identity.phone.v3": "verifyPhone",
  "waec.pin": "verifyToken",
  "waec.result": "checkResult",
  "waec.verificationPin": "verifyToken",
  "waec.verification": "verifyCertificate",
  "neco.pin": "verifyToken",
  "neco.result": "checkResult",
  "neco.everifyPin": "verifyToken",
  "neco.token": "verifyToken",
  "nbais.result": "checkResult",
  "jamb.admission": "checkAdmissionStatus",
  "jamb.letter": "getAdmissionLetter",
  "jamb.result": "checkResult",
  "jamb.olevelUpload": "uploadResult",
  "jamb.upload": "uploadResult",
  "nysc.services": "placeholder",
  "nysc.placeholder": "placeholder",
  "data.services": "purchaseData",
  "nimc.personalization": "ninPersonalization",
  "nimc.ninValidation": "ninValidation",
  "nimc.modValidation": "modValidation",
  "nimc.ipeClearance": "ipeClearance",
  account: "placeholder",
};

export const resolveProviderMethod = (providerKey) =>
  PROVIDER_ACTIONS[providerKey] || null;

export const createProviderAdapter = (implementations = {}) => {
  const adapter = {};
  PROVIDER_METHODS.forEach((method) => {
    if (typeof implementations[method] !== "function") {
      throw new Error(`Provider adapter is missing method: ${method}`);
    }
    adapter[method] = implementations[method];
  });
  return adapter;
};
