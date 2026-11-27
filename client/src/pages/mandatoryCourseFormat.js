import { seasonLabel } from "./advisingFormat";

export const mandatoryTermAvailability = (course, term) => course.requiredThisTerm
  ? "Offered · mandatory this term"
  : course.unavailableReason || (course.inCurrentRegistration ? "Already being retaken" : `Not offered in ${term ? seasonLabel(term.season) : "this term"}`);
