import { DOOR_KINDS, RESTROOM_KINDS, SPACE_TYPES } from "./entities/vocabularies";

/**
 * THE KINDS ARE A FIXED LIST, TYPED (g13, the owner's rule 14: a value and its type are typed): a door's kind, a
 * restroom's kind and the space's kind are each one of these, Claude's choice from his words, never his words kept as
 * text. Each is said back in the words beside it.
 */
export { DOOR_KINDS, RESTROOM_KINDS, SPACE_TYPES };
export const DOOR_KIND_WORDS: Record<(typeof DOOR_KINDS)[number], string> = { dock_high: "dock-high", grade_level: "grade-level", drive_in: "drive-in", rail: "rail" };
export const RESTROOM_KIND_WORDS: Record<(typeof RESTROOM_KINDS)[number], string> = { private: "private", shared: "shared", ada: "ADA" };
