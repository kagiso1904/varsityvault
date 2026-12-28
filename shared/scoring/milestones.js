import { assessSubjects, curriculum } from "./subjects.js";

// A score belongs to a single examination milestone. Final marks always
// supersede trial marks, even when final marks are lower or incomplete.
const milestones = [
  "Grade 11 Final",
  "Grade 12 June/Trial",
  "Grade 12 Final (NSC)",
];

export function latestMilestone(exams, verifiedId) {
  const rows = [...exams]
    .filter((e) => milestones.includes(e.name) && e.rows.length > 0)
    .sort((a, b) => milestones.indexOf(b.name) - milestones.indexOf(a.name));
  if (!rows.length)
    return {
      milestone: null,
      subjectCount: 0,
      complete: false,
      verified: false,
      score: null,
    };
  const latest = rows[0];
  const complete = curriculum(latest.rows);
  return {
    milestone: latest.name,
    examTypeId: latest.examTypeId,
    subjectCount: latest.rows.length,
    complete,
    verified:
      complete &&
      verifiedId != null &&
      latest.rows.every(
        (r) => String(r.VERIFICATION_STATUS_ID) === String(verifiedId),
      ),
    score: complete ? assessSubjects(latest.rows, null).total : null,
  };
}
