/**
 * ONE STEP OF GETTING STARTED (New feature 88): what it is, the sentence a press says (or the place
 * it opens), and whether the records show it done. Shared by the server, the web and the phone.
 */
export type ActivationStep = {
  key: string; label: string; why: string; say?: string; go?: string; done: boolean;
  /** The step can be texted to his own phone first (the review request, New feature 88): a "Text it to me" press. */
  toMe?: boolean;
};
export type Activation = {
  steps: ActivationStep[]; doneCount: number; total: number;
  /** "start": getting started (New feature 88); "flows": the trade's core flows, after it (New feature 93). */
  phase?: "start" | "flows";
  /** The card's heading: "Getting started" or "Your core work". */
  title?: string;
};
