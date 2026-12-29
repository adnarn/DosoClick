/**
 * Shared bulk-service metadata for the reusable bulk job page and API.
 *
 * Every bulk submission is validated against the single `trackingIdPattern`
 * value for its service (kept under that name for backwards compatibility
 * with the original NIN Personalization contract).
 */
const VALIDATION_BULK_UI = Object.freeze({
  singular: "NIN",
  plural: "NINs",
  pluralLabel: "NINs",
  uniqueLabel: "Unique NINs",
  uniquePluralLabel: "Unique NINs",
  perIdLabel: "Price per NIN",
  shortUnit: "NIN",
  shortUnits: "NINs",
  eachUnit: "NIN",
  formatRule: "11-digit NINs only",
  formatHint: "11-digit NINs only",
  submitHeading: "Submit NINs",
  submitDescription:
    "Paste many 11-digit NINs at once. We create one request and charge one fee per unique NIN.",
  placeholder:
    "Paste 11-digit NINs separated by commas, spaces, tabs, or new lines",
  helperText:
    "Separated by commas, spaces, tabs, or new lines. Duplicates are removed automatically. 11-digit NINs only; up to {maxIds} NINs per submission.",
  article: "a NIN",
  emptyErrorTitle: "No NINs yet",
  invalidErrorTitle: "Invalid NIN format",
  tooManyErrorTitle: "Too many NINs",
  checkTitle: "Check a NIN",
  checkInputLabel: "Check NIN",
  checkPlaceholder: "Enter one 11-digit NIN",
  statusResultLabel: "NIN status result",
  searchLabel: "Search NIN or reference",
  searchPlaceholder: "Exact NIN or reference",
  noJobsEmpty:
    "No bulk jobs yet. Paste NINs above to submit your first batch.",
  checkDescription:
    "Check the status of one of your NINs. Only your own jobs can be found.",
  jobsSubtitle:
    "Only jobs submitted from your account are shown. NINs are always masked.",
  confirmEncryptedNote:
    "NINs are stored encrypted. They stay masked in lists, status checks, and CSV exports.",
});

export const BULK_SERVICE_DEFINITIONS = Object.freeze({
  "nimc-nin-personalization": Object.freeze({
    enabled: true,
    inputKey: "trackingId",
    inputLabel: "Tracking ID",
    inputColumnLabel: "Tracking ID",
    maxIdsPerSubmission: 100,
    trackingIdPattern: "^[A-Za-z0-9]{6,30}$",
    slipFee: 0,
    requiresSlip: true,
    completionTitle: "NIN Personalization completed",
    columns: Object.freeze([
      "input",
      "reference",
      "status",
      "amount",
      "submitted",
      "details",
    ]),
    columnLabels: Object.freeze({
      input: "Tracking ID",
      reference: "Reference",
      status: "Status",
      amount: "Amount",
      submitted: "Submitted",
      details: "Details / slip",
    }),
    csvModes: Object.freeze(["all"]),
    copySuccessful: false,
    resultFields: Object.freeze([
      Object.freeze({
        key: "name",
        label: "Name",
        optional: true,
        sensitive: true,
        kind: "name",
      }),
      Object.freeze({
        key: "nin",
        label: "NIN",
        optional: true,
        sensitive: true,
        kind: "nin",
      }),
    ]),
    ui: Object.freeze({
      singular: "tracking ID",
      plural: "tracking IDs",
      pluralLabel: "Tracking IDs",
      uniqueLabel: "Unique IDs",
      uniquePluralLabel: "Unique tracking IDs",
      perIdLabel: "Price per ID",
      shortUnit: "ID",
      shortUnits: "IDs",
      eachUnit: "ID",
      formatRule: "letters and numbers only",
      formatHint: "Letters and numbers only",
      submitHeading: "Submit tracking IDs",
      submitDescription:
        "Paste many tracking IDs at once. We create one request and charge one fee per unique ID.",
      placeholder:
        "Paste tracking IDs separated by commas, spaces, tabs, or new lines",
      helperText:
        "Separated by commas, spaces, tabs, or new lines. Duplicates are removed automatically. Letters and numbers only; up to {maxIds} IDs per submission.",
      article: "a tracking ID",
      emptyErrorTitle: "No tracking IDs yet",
      invalidErrorTitle: "Invalid tracking ID format",
      tooManyErrorTitle: "Too many tracking IDs",
      checkTitle: "Check a tracking ID",
      checkInputLabel: "Check tracking ID",
      checkPlaceholder: "Enter one tracking ID",
      statusResultLabel: "Tracking ID status result",
      searchLabel: "Search tracking ID or reference",
      searchPlaceholder: "Exact tracking ID or reference",
      noJobsEmpty:
        "No bulk jobs yet. Paste tracking IDs above to submit your first batch.",
      checkDescription:
        "Check the status of one of your tracking IDs. Only your own jobs can be found.",
      jobsSubtitle:
        "Only jobs submitted from your account are shown. Tracking IDs are always masked.",
      confirmEncryptedNote:
        "Tracking IDs are stored encrypted. They stay masked in lists, status checks, and CSV exports.",
    }),
  }),

  "nimc-nin-validation": Object.freeze({
    enabled: true,
    inputKey: "nin",
    inputLabel: "NIN",
    inputColumnLabel: "NIN masked",
    maxIdsPerSubmission: 100,
    trackingIdPattern: "^\\d{11}$",
    slipFee: 0,
    requiresSlip: false,
    requiresDateOfBirth: true,
    completionTitle: "NIN Validation completed",
    columns: Object.freeze([
      "sn",
      "input",
      "status",
      "dob",
      "message",
      "date",
      "actions",
    ]),
    columnLabels: Object.freeze({
      sn: "S/N",
      input: "NIN masked",
      status: "Status",
      dob: "DOB",
      message: "Message",
      date: "Date / time",
      actions: "Actions",
    }),
    csvModes: Object.freeze(["success", "failed", "all"]),
    copySuccessful: false,
    resultFields: Object.freeze([
      Object.freeze({
        key: "dateOfBirth",
        label: "DOB",
        optional: true,
        sensitive: true,
        kind: "date",
      }),
    ]),
    ui: VALIDATION_BULK_UI,
  }),

  "nimc-mod-validation": Object.freeze({
    enabled: true,
    inputKey: "nin",
    inputLabel: "NIN",
    inputColumnLabel: "NIN masked",
    maxIdsPerSubmission: 100,
    trackingIdPattern: "^\\d{11}$",
    slipFee: 0,
    requiresSlip: false,
    requiresDateOfBirth: true,
    completionTitle: "Mod Validation completed",
    columns: Object.freeze([
      "sn",
      "input",
      "status",
      "dob",
      "message",
      "date",
      "actions",
    ]),
    columnLabels: Object.freeze({
      sn: "S/N",
      input: "NIN masked",
      status: "Status",
      dob: "DOB",
      message: "Message",
      date: "Date / time",
      actions: "Actions",
    }),
    csvModes: Object.freeze(["success", "failed", "all"]),
    copySuccessful: false,
    resultFields: Object.freeze([
      Object.freeze({
        key: "dateOfBirth",
        label: "DOB",
        optional: true,
        sensitive: true,
        kind: "date",
      }),
    ]),
    ui: VALIDATION_BULK_UI,
  }),

  "nimc-ipe-clearance": Object.freeze({
    enabled: true,
    inputKey: "input",
    inputLabel: "Input",
    inputColumnLabel: "Input masked",
    maxIdsPerSubmission: 100,
    trackingIdPattern: "^[A-Za-z0-9]{15}$",
    slipFee: 0,
    requiresSlip: false,
    requiresMessage: true,
    completionTitle: "IPE Clearance completed",
    columns: Object.freeze([
      "sn",
      "input",
      "status",
      "oldTrackingId",
      "nin",
      "message",
      "date",
      "actions",
    ]),
    columnLabels: Object.freeze({
      sn: "S/N",
      input: "Input masked",
      status: "Status",
      oldTrackingId: "Old tracking ID",
      nin: "NIN masked",
      message: "Message",
      date: "Date / time",
      actions: "Actions",
    }),
    csvModes: Object.freeze(["success", "failed", "all"]),
    copySuccessful: true,
    resultFields: Object.freeze([
      Object.freeze({
        key: "oldTrackingId",
        label: "Old tracking ID",
        optional: false,
        sensitive: true,
        kind: "trackingId",
      }),
      Object.freeze({
        key: "nin",
        label: "NIN",
        optional: false,
        sensitive: true,
        kind: "nin",
      }),
    ]),
    ui: Object.freeze({
      singular: "input",
      plural: "inputs",
      pluralLabel: "Inputs",
      uniqueLabel: "Unique inputs",
      uniquePluralLabel: "Unique inputs",
      perIdLabel: "Price per input",
      shortUnit: "input",
      shortUnits: "inputs",
      eachUnit: "input",
      formatRule: "15 letters or numbers only",
      formatHint: "15 letters or numbers only",
      submitHeading: "Submit inputs",
      submitDescription:
        "Paste many 15-character inputs at once. We create one request and charge one fee per unique input.",
      placeholder:
        "Paste 15-letter-or-number inputs separated by commas, spaces, tabs, or new lines",
      helperText:
        "Separated by commas, spaces, tabs, or new lines. Duplicates are removed automatically. 15 letters or numbers only; up to {maxIds} inputs per submission.",
      article: "an input",
      emptyErrorTitle: "No inputs yet",
      invalidErrorTitle: "Invalid input format",
      tooManyErrorTitle: "Too many inputs",
      checkTitle: "Check an input",
      checkInputLabel: "Check input",
      checkPlaceholder: "Enter one 15-character input",
      statusResultLabel: "Input status result",
      searchLabel: "Search input or reference",
      searchPlaceholder: "Exact input or reference",
      noJobsEmpty:
        "No bulk jobs yet. Paste inputs above to submit your first batch.",
      checkDescription:
        "Check the status of one of your inputs. Only your own jobs can be found.",
      jobsSubtitle:
        "Only jobs submitted from your account are shown. Inputs are always masked.",
      confirmEncryptedNote:
        "Inputs are stored encrypted. They stay masked in lists, status checks, and CSV exports.",
    }),
  }),
});

export const BULK_SERVICE_IDS = Object.freeze(
  Object.keys(BULK_SERVICE_DEFINITIONS),
);

export const isBulkServiceId = (serviceId) =>
  Object.prototype.hasOwnProperty.call(BULK_SERVICE_DEFINITIONS, serviceId);

export const getBulkServiceDefinition = (serviceId) => {
  if (!isBulkServiceId(serviceId)) return null;
  const definition = BULK_SERVICE_DEFINITIONS[serviceId];
  return {
    ...definition,
    columns: [...definition.columns],
    columnLabels: { ...definition.columnLabels },
    csvModes: [...definition.csvModes],
    resultFields: definition.resultFields.map((field) => ({ ...field })),
    ui: { ...definition.ui },
  };
};
