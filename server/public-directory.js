import { readFileSync } from "node:fs";
import { universityLocationDirectory } from "./university-locations.js";
import { admissionProfiles } from "./admissions-import.js";

// These public endpoints derive from bundled academic reference sources only.
// They never query or expose accounts, student records, unpublished staff edits,
// synthetic database rows, credentials, or private university submissions.
const register = JSON.parse(
  readFileSync(
    new URL("../config/universities/2027/register.json", import.meta.url),
  ),
);
const reviewedProgrammeSources = JSON.parse(
  readFileSync(
    new URL(
      "../config/universities/public-source-references.json",
      import.meta.url,
    ),
  ),
);
const applicationSources = JSON.parse(
  readFileSync(
    new URL(
      "../config/universities/public-application-sources.json",
      import.meta.url,
    ),
  ),
);
const applicationByName = new Map(
  applicationSources.map((source) => [source.university, source]),
);
const registerByName = new Map(register.map((row) => [row.name, row]));
const officialDomainAliases = {
  "wsu.ac.za": ["waltersisulu.ac.za"],
  // Confirmed the legacy sun.ac.za homepage redirected to su.ac.za on 2026-12-28.
  "sun.ac.za": ["su.ac.za"],
};
const officialSource = (value, host) => {
  try {
    const url = new URL(value);
    const domain = url.hostname.toLowerCase();
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      ![...url.searchParams.keys()].some((key) =>
        /^(token|access_token|auth|authorization|signature|sig|key|api_key|password|credential|x-amz-signature)$/i.test(
          key,
        ),
      ) &&
      [host, ...(officialDomainAliases[host] || [])].some(
        (approved) => domain === approved || domain.endsWith("." + approved),
      )
      ? url.href
      : null;
  } catch {
    return null;
  }
};
export function officialUniversitySource(value, universityName) {
  const name = String(universityName || "")
    .trim()
    .toLowerCase();
  const entry = universityLocationDirectory.find(
    (u) =>
      u.name.toLowerCase() === name ||
      u.aliases?.some((alias) => alias.toLowerCase() === name),
  );
  return entry ? officialSource(value, entry.host) : null;
}

export function publicDirectory() {
  const universities = universityLocationDirectory.map((entry) => {
    const policy = registerByName.get(entry.name);
    const applicationRecord = applicationByName.get(entry.name);
    if (
      !applicationRecord ||
      ![
        "opened_official_page",
        "indexed_official_page",
        "homepage_application_link",
        "official_page_unconfirmed",
      ].includes(applicationRecord.evidence)
    )
      throw new Error(
        "Missing or invalid application source evidence: " + entry.name,
      );
    const applicationInformation = officialSource(
      applicationRecord.applicationInformation,
      entry.host,
    );
    if (
      (applicationRecord.evidence === "official_page_unconfirmed") !==
      !applicationInformation
    )
      throw new Error(
        "Official application information URL not confirmed: " + entry.name,
      );
    const guide = applicationRecord.earlierApplicationGuide;
    const guideUrl = guide ? officialSource(guide.url, entry.host) : null;
    if (
      guide &&
      (!guideUrl ||
        !Number.isInteger(guide.year) ||
        guide.year >= 2028 ||
        !guide.scope)
    )
      throw new Error(
        "Invalid earlier official application guide: " + entry.name,
      );
    return {
      id: policy?.id || entry.host,
      shortName: policy?.short || "",
      name: entry.name,
      cities: [...new Set(entry.locations.map((location) => location.city))],
      city: entry.locations[0]?.city ?? null,
      province: entry.locations[0]?.province ?? null,
      locations: entry.locations.map(({ city, province }) => ({
        city,
        province,
      })),
      website: officialSource(entry.source, entry.host),
      applicationInformation,
      applicationInformationEvidence: applicationRecord.evidence,
      applicationInformationChecked: applicationRecord.checked,
      ...(guide
        ? {
            earlierApplicationGuide: {
              url: guideUrl,
              year: guide.year,
              scope: guide.scope,
            },
          }
        : {}),
    };
  });
  return { intake: 2028, count: universities.length, universities };
}

export function publicProgrammeReferences() {
  const universities = new Map(
    universityLocationDirectory.map((entry) => [entry.name, entry]),
  );
  const references = admissionProfiles
    .filter((row) => !row.optional && row.config.active !== false)
    .flatMap((row) => {
      const entry = universities.get(row.university);
      if (!entry) return [];
      return [
        {
          universityId: registerByName.get(entry.name)?.id || entry.host,
          qualification: row.qualification,
          entryRoute: "school_leaver",
          sourceAcademicYear: row.config.sourceAcademicYear ?? null,
          referenceBasis:
            row.config.requirementsBasis === "existing_project_profile"
              ? "project_configured"
              : "earlier_source",
          source: officialSource(row.config.source, entry.host),
          // These are planning references, not a current offer or admission result.
          status: "planning_reference",
        },
      ];
    });
  const bundledCount = references.length;
  for (const row of reviewedProgrammeSources) {
    const entry = universities.get(row.university);
    const source = entry && officialSource(row.source, entry.host);
    if (!entry || !source)
      throw new Error("Invalid reviewed public programme source");
    const { university } = row;
    if (
      !["school_leaver", "tertiary_progression"].includes(row.entryRoute) ||
      !/^[A-Z][0-9]{5}$/.test(row.programmeCode)
    )
      throw new Error("Invalid reviewed programme entry route or code");
    references.push({
      qualification: row.qualification,
      programmeCode: row.programmeCode,
      entryRoute: row.entryRoute,
      nqfLevel: row.nqfLevel,
      credits: row.credits,
      durationYears: row.durationYears,
      deliveryCampus: row.deliveryCampus,
      sourceCheckedDate: row.sourceCheckedDate,
      summary: row.summary,
      searchKeywords: row.searchKeywords,
      source,
      universityId: registerByName.get(university)?.id || entry.host,
      sourceAcademicYear: null,
      referenceBasis: "official_programme_page",
      status: "planning_reference",
    });
  }
  return {
    intake: 2028,
    count: references.length,
    bundledCount,
    reviewedSourceCount: references.length - bundledCount,
    references,
  };
}
