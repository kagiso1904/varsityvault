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

// The current relational model stores one result per subject and exam milestone;
// it does not represent dated final-NSC attempts or combine them across certificates.
export function academicScopeNotice(universityName) {
  if (String(universityName).trim().toLowerCase() !== "university of cape town")
    return null;
  return "This academic score uses a single saved examination. UCT's 2027 prospectus describes using the best final mark when an NSC subject is repeated. Varsity Vault cannot combine repeat attempts or calculate all faculty-specific selection factors. If you repeated subjects, check your official result statements with UCT and your educator; follow the current official intake requirements.";
}
