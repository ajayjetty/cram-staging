/**
 * Where a run-report step's PROSE is allowed to appear.
 *
 * WHY THIS EXISTS
 *
 * A run report is drawn by two components from one list. `Dashboard` renders the reply body -
 * the receipts strip and the prominent "Your move" cards, and `CrewWork` renders the crew
 * panel beside it. Both read the same `steps`, and neither knew what the other had already
 * shown, so the same paragraph landed on screen twice: an owner step's instruction appeared
 * in full as a "Your move" card AND again as the panel's evidence line, four identical lines
 * side by side. That reads as a rendering bug rather than emphasis.
 *
 * Patching it at one call site is what produced the bug in the first place, the guard lived
 * in `CrewWork` and nothing said why, so the next surface to read `steps` would repeat it.
 * The rule now lives HERE, both surfaces ask, and adding a third surface means asking too.
 *
 * ⚠️ THE RULE IS ABOUT PROSE, NOT ABOUT STEPS. A step's title and its badge SHOULD appear in
 * both places, the panel's job on a run report is to account for every step, including the
 * ones the crew could not finish, so dropping the row entirely would leave the report
 * describing work its own panel refused to list. It is the PARAGRAPH that gets one home.
 */
export type ProseHome = "body" | "panel";

/**
 * `body` for a step the owner has to act on, `panel` for everything else.
 *
 * An owner step's instruction is the one thing on the card they must read and do, so it earns
 * the prominent treatment in the reply. Finished work is a receipt, and receipts belong in
 * the panel with the agent who produced them.
 */
export function proseHome(step: { state?: string | null }): ProseHome {
  return step?.state === "owner" ? "body" : "panel";
}

/** Convenience for the render sites, so neither has to remember which side it is. */
export function showsProse(step: { state?: string | null }, surface: ProseHome): boolean {
  return proseHome(step) === surface;
}
