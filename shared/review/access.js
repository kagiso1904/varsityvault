import { isRequiredBeforeProvisional } from "./documents.js";

// University representatives do not receive learner identity or evidence until
// a career educator has screened the internal application.
export const representativeVisibleStatuses = Object.freeze([
  "Screened by Career Teacher",
  "Provisionally Accepted",
  "Final Matric Verified",
  "Admitted",
  "Rejected",
  "Offer Revoked",
]);
const finalEvidenceStatuses = new Set([
  "Provisionally Accepted",
  "Final Matric Verified",
  "Admitted",
  "Offer Revoked",
]);
export const representativeCanView = (status) =>
  representativeVisibleStatuses.includes(status);
export function representativeExamNames(status) {
  if (!representativeCanView(status)) return [];
  return [
    "Grade 11 Final",
    ...(finalEvidenceStatuses.has(status) ? ["Grade 12 Final (NSC)"] : []),
  ];
}
export function representativeDocumentAllowed(status, documentType, config) {
  if (!representativeCanView(status) || !documentType) return false;
  if (isRequiredBeforeProvisional(documentType, config)) return true;
  return (
    finalEvidenceStatuses.has(status) &&
    documentType.DOCUMENT_TYPE_NAME === "Final NSC Certificate"
  );
}
