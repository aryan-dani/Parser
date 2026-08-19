import type { ApplicantDocument, ProfileCompletionStatus } from "./types";

/** ProHireX checklist field names (including known typos). */
const CHECKLIST_FIELDS: { key: keyof ApplicantDocument | string; label: string; check: (a: ApplicantDocument) => boolean }[] = [
  {
    key: "preffered_Locations",
    label: "preffered_Locations",
    check: (a) => (a.preffered_Locations?.length ?? 0) > 0 || (a.preferredLocations?.length ?? 0) > 0,
  },
  {
    key: "noticePeriod",
    label: "noticePeriod",
    check: (a) => a.noticePeriod != null && a.noticePeriod >= 0,
  },
  {
    key: "currentCTC",
    label: "currentCTC",
    check: () => false, // Parser never extracts salary; always missing unless caller supplies metadata
  },
  {
    key: "education",
    label: "education",
    check: (a) => (a.education?.length ?? 0) > 0,
  },
  {
    key: "C2H_Price",
    label: "C2H_Price",
    check: () => false,
  },
  {
    key: "F2H_Price",
    label: "F2H_Price",
    check: () => false,
  },
];

export function computeProfileCompletion(applicant: ApplicantDocument): ProfileCompletionStatus {
  const missingFields: string[] = [];
  let filled = 0;

  for (const item of CHECKLIST_FIELDS) {
    if (item.check(applicant)) {
      filled += 1;
    } else {
      missingFields.push(item.label);
    }
  }

  const total = CHECKLIST_FIELDS.length;
  const percentage = Math.round((filled / total) * 100);
  const status: ProfileCompletionStatus["status"] =
    percentage >= 100 ? "Complete" : percentage >= 50 ? "Pending" : "Incomplete";

  return { percentage, status, missingFields };
}
