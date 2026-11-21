/**
 * THE PLATFORMS A SOCIAL POST IS DRAFTED FOR, ONE LIST (the desk, 10-13, from the tester's #3643/#3644: the app offered
 * "LinkedIn, Instagram, Facebook, Google or X", then said it cannot draft for LinkedIn). What the model is shown and what
 * the tool takes are both this list, so a choice offered is one that drafts. LinkedIn is not on it (socialConnector.ts
 * NOT_POSTED_PLATFORMS). Pure, no imports: the catalog reads it.
 */
export const DRAFTED_PLATFORMS = ["facebook", "instagram", "twitter", "google", "yelp"] as const;
export type DraftedPlatform = (typeof DRAFTED_PLATFORMS)[number];
// parse-only: a typed platform enum
export const isDraftedPlatform = (p: string): p is DraftedPlatform => (DRAFTED_PLATFORMS as readonly string[]).includes(p);
