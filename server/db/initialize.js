import {
  admissionProfiles,
  loadAdmissionProfiles,
} from "../admissions-import.js";
import { seedLookups } from "../seed.js";
import { universityLocationDirectory } from "../university-locations.js";

export function initializePostgres(store) {
  return store.migrate("002-reference-catalogue", async (db) => {
    await seedLookups(db);
    const universities = await db.list("UNIVERSITIES");
    const program = await db.insert("PROGRAMS", {
      PROGRAM_NAME: "Undergraduate",
    });
    const qualifications = new Map();

    for (const profile of admissionProfiles) {
      if (profile.optional) continue;
      const names = new Set(
        [
          profile.university,
          ...(universityLocationDirectory.find(
            (entry) => entry.name === profile.university,
          )?.aliases || []),
        ].map((name) => name.toLowerCase()),
      );
      const university = universities.find((row) =>
        names.has(row.UNIVERSITY_NAME.toLowerCase()),
      );
      if (!university)
        throw new Error(
          `University missing from initial directory: ${profile.university}`,
        );

      const key = profile.qualification.toLowerCase();
      if (!qualifications.has(key)) {
        const qualification = await db.insert("QUALIFICATIONS", {
          QUAL_NAME: profile.qualification,
          PROGRAM_ID: program.PROGRAM_ID,
        });
        qualifications.set(key, qualification.QUAL_ID);
      }
      await db.insert("UNI_QUALIFICATIONS", {
        UNIVERSITY_ID: university.UNIVERSITY_ID,
        QUAL_ID: qualifications.get(key),
      });
    }
    await loadAdmissionProfiles(db);
  });
}
