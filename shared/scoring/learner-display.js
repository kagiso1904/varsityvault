export function learnerAvailability(value) {
  return (
    {
      Open: "Applications open",
      Closed: "Applications closed",
      "Not yet open": "Applications open later",
      Inactive: "Applications unavailable",
      "Closing time unconfirmed":
        "Closing time not published — check the university directly",
    }[value] || "Application dates and requirements are not available yet"
  );
}
export function learnerAssessmentStatus(value) {
  if (String(value).startsWith("Planning estimate")) return value;
  return /programme requirements pending verification|requirements pending verification/i.test(
    String(value),
  )
    ? "Admission requirements are not available yet. Check the university information below."
    : value;
}
