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
    typeof config.source === "string" &&
    config.source.startsWith("https://") &&
    Number.isFinite(config.minScore) &&
    /^\d{4}-\d{2}-\d{2}$/.test(config.sourceClosingDate || "") &&
    Number.isFinite(Date.parse(config.sourceClosingDate)) &&
    new Date(config.sourceClosingDate).toISOString().slice(0, 10) ===
      config.sourceClosingDate &&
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
