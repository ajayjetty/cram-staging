/**
 * THE OWNER'S KNOWLEDGE FEED'S WORDS, ONE PLACE FOR THE SERVER AND THE SCREENS (the owner's spec, 10-22). Pure.
 */

/** The privacy promise, word for word as the owner wrote it (10-22). Shown with his knowledge on every screen, and said when asked. */
export const PRIVACY_PROMISE = "Your notes and chats are yours. We never share or sell them, and never use them to train AI models. Nothing goes out without your yes. You can see, edit or delete anything you've told us.";

/**
 * WHAT HAPPENS TO BACKUPS, IN PLAIN WORDS (the owner's decision, 10-22), said under the promise. How many days the database's own
 * backups are kept is a setting of the database service nobody here reads (Supabase: Database, Backups); until it is on file the
 * line says they go on their normal schedule, never a number.
 */
export const BACKUPS_LINE = "When you delete something, it is erased from the app at once. Older backups are removed on their normal schedule.";

/** The one question at the end of the morning brief (the owner's spec, 10-22). */
export const MORNING_ASK = "Anything happen yesterday?";

/** The heading of today's entries on the right panel (the owner's spec, 10-22). */
export const ADDED_TODAY = "Added to your knowledge today";

/** Who may see an entry, as stored, and as he reads it. */
export const KNOWLEDGE_USAGE_WORDS = { private: "Private", internal: "Internal", publishable: "Approved for public use" } as const;

/** The records an entry can be tied to, by kind. */
export const KNOWLEDGE_LINK_KINDS = ["property", "listing", "contact", "deal", "search", "tenancy"] as const;
