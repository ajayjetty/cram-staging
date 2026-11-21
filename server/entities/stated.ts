/**
 * THE NULLS A TARGETED WRITE STATES (rule 2, the owner's lifecycle rule 10-20): the names of a patch whose value is null (or
 * blank words), for a door whose every value is one its caller states (a send time taken off, a task reopened, an undo
 * putting a fact back to none). Passed as the store's UpdateCtx.clear, so that door takes those facts off; a door that
 * rebuilds a record from what it read never uses it, and its nulls never clear. A leaf module: no imports. Pure.
 */
export const nullsStated = (patch: Record<string, unknown>): string[] =>
  Object.keys(patch).filter((k) => patch[k] === null || (typeof patch[k] === "string" && (patch[k] as string).trim() === ""));
