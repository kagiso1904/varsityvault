// Read-only coverage report for bundled academic sources; no database access.
import { admissionProfiles } from "../server/admissions-import.js";
import { hasCurrentAdmissionSource } from "../shared/scoring/provenance.js";
import {
  publicDirectory,
  publicProgrammeReferences,
} from "../server/public-directory.js";
const counts = (rows, get) => {
  const result = {};
  for (const row of rows) {
    const key = String(get(row) ?? "unknown");
    result[key] = (result[key] || 0) + 1;
  }
  return Object.fromEntries(
    Object.entries(result).sort(([a], [b]) => a.localeCompare(b)),
  );
};
const mandatory = admissionProfiles.filter((row) => !row.optional);
const publicReferences = publicProgrammeReferences().references;
console.log(
  JSON.stringify(
    {
      profiles: admissionProfiles.length,
      mandatory: mandatory.length,
      optional: admissionProfiles.length - mandatory.length,
      currentAttestedSources: admissionProfiles.filter((row) =>
        hasCurrentAdmissionSource(row.config, row.config.closingDate),
      ).length,
      sourceAcademicYear: counts(
        admissionProfiles,
        (row) => row.config.sourceAcademicYear,
      ),
      requirementsBasis: counts(
        admissionProfiles,
        (row) => row.config.requirementsBasis,
      ),
      calendarBasis: counts(
        admissionProfiles,
        (row) => row.config.calendarBasis,
      ),
      approvalBasis: counts(
        admissionProfiles,
        (row) => row.config.approvalBasis,
      ),
      scoringStatus: counts(
        admissionProfiles,
        (row) => row.config.scoring?.status,
      ),
      qualificationInput: counts(
        admissionProfiles,
        (row) => row.config.scoring?.qualification,
      ),
      mandatoryByUniversity: counts(mandatory, (row) => row.university),
      projectConfiguredByUniversity: counts(
        admissionProfiles.filter(
          (row) => row.config.requirementsBasis === "existing_project_profile",
        ),
        (row) => row.university,
      ),
      unknownSourceYearByUniversity: counts(
        admissionProfiles.filter(
          (row) => row.config.sourceAcademicYear == null,
        ),
        (row) => row.university,
      ),
      technicalReviewByUniversity: counts(
        admissionProfiles.filter(
          (row) => row.config.scoring?.status !== "READY",
        ),
        (row) => row.university,
      ),
      recordedConfirmedStudyModes: admissionProfiles.filter(
        (row) => row.config.confirmedStudyModes?.length,
      ).length,
      universityApplicationInformationEvidence: counts(
        publicDirectory().universities,
        (row) => row.applicationInformationEvidence,
      ),
      earlierOfficialApplicationGuides: publicDirectory()
        .universities.filter((u) => u.earlierApplicationGuide)
        .map((u) => ({
          university: u.name,
          year: u.earlierApplicationGuide.year,
          scope: u.earlierApplicationGuide.scope,
        })),
      publicReferences: publicReferences.length,
      publicReferenceEntryRoutes: counts(
        publicReferences,
        (row) => row.entryRoute,
      ),
      independentlyReviewedProgrammeReferences: publicReferences
        .filter((row) => row.referenceBasis === "official_programme_page")
        .map((row) => ({
          code: row.programmeCode,
          checked: row.sourceCheckedDate,
          route: row.entryRoute,
        })),
      publicReferenceSourceLinks: publicReferences.filter((row) => row.source)
        .length,
      publicReferenceBasis: counts(
        publicReferences,
        (row) => row.referenceBasis,
      ),
    },
    null,
    2,
  ),
);
