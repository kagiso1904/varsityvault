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
const registerByName = new Map(register.map((row) => [row.name, row]));
const officialSource = (value, host) => {
  try {
    const url = new URL(value);
    const domain = url.hostname.toLowerCase();
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (domain === host || domain.endsWith("." + host))
      ? url.href
      : null;
  } catch {
    return null;
  }
};

export function publicDirectory() {
  const universities = universityLocationDirectory.map((entry) => {
    const policy = registerByName.get(entry.name);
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
  return { intake: 2028, count: references.length, references };
}
