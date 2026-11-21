/** One flow of a trade, with a sentence to try and the tool that sentence runs (Improvements 110 and 112). */
export type FlowTip = { flow: string; say: string; tool: string };

/** A way to START something new from a core flow, on a new chat (Improvement 127): its button, and the sentence it sends. */
export type FlowStart = { label: string; say: string };
