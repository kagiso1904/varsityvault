import {
  admissionEvidenceLabel,
  hasCurrentAdmissionSource,
} from "./provenance.js";
const line = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
const date = (value) =>
  /^\d{4}-\d{2}-\d{2}/.test(String(value ?? ""))
    ? String(value).slice(0, 10)
    : "Not confirmed";
const source = (value) => {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password)
      return "Check the official university website";
    // Do not include tracking or signed-access tokens in an exported file.
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return "Check the official university website";
  }
};
export function comparisonPlanKey(personId) {
  return "vv-comparison-plan-" + String(personId);
}
export function sanitizeComparisonPlan(value, offeringIds, examIds) {
  const allowed = new Set(offeringIds.map(String));
  const requested = Array.isArray(value?.offeringIds)
    ? value.offeringIds.map(String)
    : [];
  const selected = [
    ...new Set(requested.filter((id) => allowed.has(id))),
  ].slice(0, 3);
  const exam = String(value?.examTypeId ?? "");
  return {
    offeringIds: selected,
    examTypeId: examIds.map(String).includes(exam) ? exam : "",
  };
}

// The downloadable document is intentionally public-material only: no marks,
// personal identities, verification states, file names or document contents.
export function planningChecklist(comparisons) {
  const lines = [
    "VARSITY VAULT — UNIVERSITY STUDY PLAN",
    "Planning checklist for the 2028 intake",
    "",
    "This is not an application, admission offer, or confirmation of qualification availability. Confirm the latest requirements, dates, campus, fees and study mode with the university. Private academic results and document status are not included.",
    "",
  ];
  comparisons.slice(0, 3).forEach((result, index) => {
    const offering = result.offering || {},
      config = offering.config || {};
    const current = hasCurrentAdmissionSource(
      config,
      offering.APPLICATION_CLOSING_DATE,
    );
    lines.push(
      index + 1 + ". " + line(offering.qualification),
      "University: " + line(offering.university),
      "Source status: " +
        admissionEvidenceLabel(config, offering.APPLICATION_CLOSING_DATE),
      (current
        ? "Staff-reviewed closing date (confirm with institution): "
        : "Planning date only — NOT a confirmed deadline: ") +
        date(offering.APPLICATION_CLOSING_DATE) +
        (current
          ? config.closingTimeBasis === "official_source"
            ? " at " + line(config.closingTime) + " SAST"
            : " (closing time not published; contact university)"
          : ""),
      "Linked source: " + source(offering.officialSource),
      "Study modes: " +
        (current
          ? config.confirmedStudyModes
              .map((mode) => line(mode.label))
              .join(", ")
          : "Not confirmed"),
      "Delivery campus: " +
        (current && config.deliveryCampusNote
          ? line(config.deliveryCampusNote)
          : "Not confirmed"),

      "Configured initial document checklist (confirm additional requirements):",
    );
    const names = Array.isArray(result.requiredDocuments)
      ? result.requiredDocuments.map(line).filter(Boolean)
      : [];
    if (names.length)
      for (const name of [...new Set(names)]) lines.push("  [ ] " + name);
    else lines.push("  [ ] Check university's latest document requirements");
    lines.push(
      "  [ ] Check official 2028 programme details and application instructions",
      "  [ ] Confirm campus, fees and study mode",
      "  [ ] Record progress in your own workspace",
      "",
    );
  });
  return lines.join("\n");
}
