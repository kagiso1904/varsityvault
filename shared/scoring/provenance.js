export function admissionDateValid(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function admissionTimeValid(value) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
// A configured planning profile is not proof of an officially published intake.
export function hasCurrentAdmissionSource(
  config = {},
  closingDate = undefined,
) {
  const close =
    closingDate instanceof Date
      ? Number.isNaN(closingDate.getTime())
        ? ""
        : closingDate.toISOString().slice(0, 10)
      : String(closingDate ?? "").slice(0, 10);
  return (
    config.status === "verified" &&
    config.intake === 2028 &&
    config.sourceAcademicYear === config.intake &&
    config.approvalBasis === "manual_source_attestation" &&
    config.calendarBasis === "official_source" &&
    config.sourceDomainBasis === "official_university_domain" &&
    typeof config.source === "string" &&
    config.source.startsWith("https://") &&
    Number.isFinite(config.minScore) &&
    Array.isArray(config.confirmedStudyModes) &&
    config.confirmedStudyModes.length > 0 &&
    config.confirmedStudyModes.every(
      (mode) =>
        Number.isSafeInteger(mode.id) &&
        mode.id > 0 &&
        typeof mode.label === "string" &&
        !!mode.label.trim(),
    ) &&
    new Set(config.confirmedStudyModes.map((mode) => mode.id)).size ===
      config.confirmedStudyModes.length &&
    (config.scoring
      ? config.scoring.status === "READY" &&
        config.scoringMethodBasis === "configured_policy"
      : config.scoringMethodBasis === "standard_six_subject_aps") &&
    admissionDateValid(config.sourceClosingDate) &&
    admissionDateValid(config.sourceOpeningDate) &&
    config.openingDate === config.sourceOpeningDate &&
    config.sourceOpeningDate <= config.sourceClosingDate &&
    ((config.closingTimeBasis === "official_source" &&
      admissionTimeValid(config.closingTime) &&
      config.sourceClosingTime === config.closingTime) ||
      (config.closingTimeBasis === "not_published" &&
        config.closingTime == null &&
        config.sourceClosingTime == null)) &&
    (closingDate === undefined || close === config.sourceClosingDate)
  );
}

export function admissionEvidenceLabel(config = {}, closingDate = undefined) {
  if (hasCurrentAdmissionSource(config, closingDate))
    return "2028 source reviewed by staff";
  if (
    config.sourceAcademicYear != null &&
    config.sourceAcademicYear !== config.intake
  )
    return "Planning estimate from " + config.sourceAcademicYear + " source";
  if (config.calendarBasis === "configured_intake_window")
    return "Configured planning dates — not confirmed";
  return "2028 requirements and dates awaiting source review";
}

export function qualifyAssessment(result, config) {
  if (hasCurrentAdmissionSource(config)) return result;
  const { eligible, ...rest } = result;
  return {
    ...rest,
    eligible: false,
    planningOutcome: eligible
      ? "meets_configured_minimum"
      : "below_configured_minimum",
    status: "Planning estimate — 2028 requirements pending verification",
  };
}

// A directory rename must not silently change an older staff attestation.
export function matchingStudyModes(config = {}, directory = []) {
  const modes = Array.isArray(config.confirmedStudyModes)
    ? config.confirmedStudyModes
    : [];
  return directory.filter((mode) =>
    modes.some(
      (confirmed) =>
        String(confirmed.id) === String(mode.STUDY_MODE_ID) &&
        confirmed.label === mode.STUDY_MODE_NAME,
    ),
  );
}
