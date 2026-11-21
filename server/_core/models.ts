/**
 * THE ONE PLACE A MODEL, OR A MODEL VENDOR'S ADDRESS, IS NAMED (Improvement 39).
 *
 * The owner's rule: every layer swappable. Before this, eleven files each named a model or a
 * vendor's address for themselves, so swapping one meant finding them all. Now a model is named
 * here by the JOB it does, each with the setting that overrides it, and a vendor's address is
 * built here. Nothing else in `server/` or `shared/` names either: a test fails on a new one
 * (server/_core/models.test.ts).
 *
 * To swap a model: set its variable in Railway. To change a default: change it here.
 * This file imports nothing of ours, so anything may import it (env.ts does).
 *
 * The brain's own model has no default: it is whatever CHAT_ROUTER_MODEL or ORCHESTRATOR_MODEL
 * says (modelFor.brain). Every words model is Claude, reached through Claude's own service
 * (server/_core/claudeClient.ts); only the answer-engine probes, pictures, search vectors and
 * recordings go to other vendors, because each asks that vendor itself or Claude does not do it.
 */

/** The default for each job. The variable beside each job below overrides it. */
export const DEFAULT_MODEL = {
  /** Every call that names no model of its own: Claude, through Claude's own service (10-05: every model call goes to Claude). */
  general: "claude-haiku-4-5",
  /** Asking each answer engine what it says (visibility probes, market sources, research). */
  askGemini: "gemini-2.5-flash",
  askOpenAi: "gpt-4o-mini",
  askPerplexity: "sonar",
  /** The phone receptionist's turns: the fastest Claude, because a caller is on the line. */
  receptionist: "claude-haiku-4-5",
  /** Pictures: the first choice, the one that draws when it is gone, and the one that edits. */
  image: "imagen-4.0-generate-001",
  imageDraw: "gemini-2.5-flash-image",
  imageEdit: "gemini-2.5-flash-image",
  /** Turning text into vectors for search. See EMBED_DIM before changing it. */
  embed: "text-embedding-3-small",
  /** A recording to words. */
  transcribe: "whisper-1",
  /** A voice note from the phone to words. */
  voiceNote: "gemini-2.5-flash",
  /** Reading a business's whole website into notes: a summarising job for the small Claude. */
  websiteRead: "claude-haiku-4-5",
  /** A PDF report's one sandbox call: Claude reads the whole report and hands over every space (marketReportReader.ts runReportRead). The big Claude. */
  reportCodeReader: "claude-opus-5-5",
} as const;

/**
 * The model for a job, read at the moment of the call. Each keeps the exact setting names and
 * the exact order they were read in before, so nothing behaves differently.
 */
export const modelFor = {
  general: (): string => (process.env.GENERAL_MODEL ?? "").trim() || DEFAULT_MODEL.general,
  /** The chat brain's model, which has no default (server/chatRouter.ts routerModel reads the same). */
  brain: (): string => (process.env.CHAT_ROUTER_MODEL ?? "").trim() || (process.env.ORCHESTRATOR_MODEL ?? "").trim(),
  /** Visibility probes and market sources. */
  geoGemini: (): string => process.env.GEO_GEMINI_MODEL || DEFAULT_MODEL.askGemini,
  geoOpenAi: (): string => process.env.GEO_OPENAI_MODEL || DEFAULT_MODEL.askOpenAi,
  geoPerplexity: (): string => process.env.GEO_PERPLEXITY_MODEL || DEFAULT_MODEL.askPerplexity,
  /** Web research: its own setting first, then the probes' setting. */
  researchGemini: (): string => process.env.RESEARCH_GEMINI_MODEL || process.env.GEO_GEMINI_MODEL || DEFAULT_MODEL.askGemini,
  researchOpenAi: (): string => process.env.RESEARCH_OPENAI_MODEL || process.env.GEO_OPENAI_MODEL || DEFAULT_MODEL.askOpenAi,
  researchPerplexity: (): string => process.env.RESEARCH_MODEL || process.env.GEO_PERPLEXITY_MODEL || DEFAULT_MODEL.askPerplexity,
  receptionist: (): string => process.env.RECEPTIONIST_LLM_MODEL || DEFAULT_MODEL.receptionist,
  /** The website button's read of the whole site (the owner's site crawler): its own setting first. */
  websiteRead: (): string => process.env.WEBSITE_READ_MODEL || DEFAULT_MODEL.websiteRead,
  /** The sandbox call of a report's read (marketReportReader.ts runReportRead); a setting, so another Claude can be tried on the same files. */
  reportCodeReader: (): string => (process.env.REPORT_CODE_READER_MODEL ?? "").trim() || DEFAULT_MODEL.reportCodeReader,
  image: (): string => process.env.IMAGE_MODEL || DEFAULT_MODEL.image,
  imageDraw: (): string => process.env.IMAGE_GEN_MODEL || DEFAULT_MODEL.imageDraw,
  imageEdit: (): string => process.env.IMAGE_EDIT_MODEL || DEFAULT_MODEL.imageEdit,
  embed: (): string => process.env.EMBED_MODEL ?? DEFAULT_MODEL.embed,
  /** New settings (Improvement 39): these two were fixed in the code. */
  transcribe: (): string => process.env.TRANSCRIBE_MODEL || DEFAULT_MODEL.transcribe,
  voiceNote: (): string => process.env.VOICE_NOTE_MODEL || DEFAULT_MODEL.voiceNote,
};

/**
 * The size of a vector the search index stores. It is fixed in a database column
 * ("documentChunks".embedding), so an embedding model of another size needs a migration and a
 * re-index, not only a setting.
 */
export const EMBED_DIM = 1536;

// ── Vendors' addresses ───────────────────────────────────────────────────────────

const base = (override: string | undefined, standard: string): string => (override?.trim() || standard).replace(/\/+$/, ""); // parse-only: a URL's trailing slash

/**
 * Where each model vendor is reached. The variable beside each points it somewhere else (a
 * proxy, another region) without a code change. New in Improvement 39; unset, the addresses
 * are the ones that were written into the code.
 */
export const vendorBase = {
  openAi: (): string => base(process.env.VENDOR_OPENAI_URL, "https://api.openai.com/v1"),
  perplexity: (): string => base(process.env.VENDOR_PERPLEXITY_URL, "https://api.perplexity.ai"),
  gemini: (): string => base(process.env.VENDOR_GEMINI_URL, "https://generativelanguage.googleapis.com/v1beta"),
};

export const vendorAddress = {
  openAiResponses: (): string => `${vendorBase.openAi()}/responses`,
  openAiChat: (): string => `${vendorBase.openAi()}/chat/completions`,
  perplexityChat: (): string => `${vendorBase.perplexity()}/chat/completions`,
  /** Google's own endpoint for a model: generateContent for words and pictures, predict for Imagen. */
  geminiGenerate: (model: string): string => `${vendorBase.gemini()}/models/${model}:generateContent`,
  geminiPredict: (model: string): string => `${vendorBase.gemini()}/models/${model}:predict`,
  openAiEmbeddings: (): string => `${vendorBase.openAi()}/embeddings`,
};


// ── What each costs, when the provider does not say ──────────────────────────────

/**
 * Dollars per million: [input, reused input, output]. Used only for a call no table below prices: a call to Claude's
 * own service is priced by CLAUDE_PRICES below, which counts the reuse charges (bug 42).
 */
export const PRICES: Record<string, [number, number, number]> = {
  "claude-opus-5-5": [4, 0.2, 20],
  "claude-sonnet-5": [2, 0.2, 10],
  "claude-haiku-4-5": [1, 0.1, 5],
  "claude-fable-5-1": [10, 0.25, 50],
  "gpt-4o": [2.5, 1.25, 10],
  "gpt-4o-mini": [0.15, 0.075, 0.6],
  "text-embedding-3-small": [0.02, 0.02, 0],
  "text-embedding-3-large": [0.13, 0.13, 0],
  "gemini-2.5-flash": [0.3, 0.075, 2.5],
  "sonar": [1, 1, 1],
};
/** A model with no price here is priced as this one. */
export const UNKNOWN_PRICED_AS = "gpt-4o";
/** Per image, for the image models. */
export const IMAGE_PRICE: Record<string, number> = { imagen: 0.04, "gemini-2.5-flash-image": 0.039 };

/**
 * Claude's own service, by model family: dollars per million tokens for fresh input, reused,
 * stored for five minutes, stored for an hour, and output (server/_core/claudeClient.ts). The
 * first family that matches a model's name is its price; an unknown one is priced as the first.
 */
export const CLAUDE_PRICES: Array<[RegExp, [number, number, number, number, number]]> = [
  [/^claude-opus-5-5/, [4, 0.2, 5, 8, 20]],
  [/^claude-opus-(5|4-8|4-7|4-6)/, [5, 0.5, 6.25, 10, 25]],
  [/^claude-sonnet-5/, [2, 0.2, 2.5, 4, 10]],
  [/^claude-sonnet-4/, [3, 0.3, 3.75, 6, 15]],
  [/^claude-haiku-4-5/, [1, 0.1, 1.25, 2, 5]],
  [/^claude-(fable|mythos)-5/, [10, 0.25, 12.5, 20, 50]],
];
