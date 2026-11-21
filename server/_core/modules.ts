/**
 * THE MODULES OF CRAM, AND WHICH ARE SWITCHED ON.
 *
 * Cram is one product with modules inside. The core (typed records, links, search, the chat, actions with approval,
 * memory, tasks, accounts) is always on. Each module below can be switched on or off with one setting:
 *
 *     CRAM_MODULES=file-reading,form-filling,real-estate
 *
 * Unset, the list above is what runs: the modules that have been proven. Inbox, phone answering and front of house
 * ship switched off until each has been proven; switching one on is the builder's own decision, made in their own
 * settings. A module that is off is refused at the edge: its public addresses answer "not found", and the calls that
 * would hand something to an outside service return a refusal and send nothing.
 *
 * This file imports nothing of ours.
 */
export const MODULES = ["file-reading", "form-filling", "real-estate", "inbox", "phone-answering", "front-of-house"] as const;
export type ModuleName = (typeof MODULES)[number];

/** On when nothing is set. */
export const DEFAULT_MODULES: readonly ModuleName[] = ["file-reading", "form-filling", "real-estate"];

export const MODULE_WORDS: Record<ModuleName, string> = {
  "file-reading": "File reading",
  "form-filling": "Form filling",
  "real-estate": "The real estate module",
  "inbox": "The inbox",
  "phone-answering": "Phone answering",
  "front-of-house": "Front of house",
};

/** The modules switched on, read from CRAM_MODULES each time (a test may change it). Unknown names are ignored. */
export function modulesOn(): Set<ModuleName> {
  const raw = process.env.CRAM_MODULES;
  if (raw == null || !raw.trim()) return new Set(DEFAULT_MODULES);
  const named = raw.split(",").map((s) => s.trim().toLowerCase());
  return new Set(MODULES.filter((m) => named.includes(m))); // parse-only: a setting, split at its commas
}

export function moduleOn(name: ModuleName): boolean {
  return modulesOn().has(name);
}

/** Why a module's work did not run, in plain words; null when the module is on. */
export function moduleOff(name: ModuleName): string | null {
  return moduleOn(name) ? null : `${MODULE_WORDS[name]} is switched off on this server, so nothing was sent. Add "${name}" to the CRAM_MODULES setting to switch it on.`;
}

/** The public addresses that belong to a module. A request to one while its module is off is answered "not found". */
const PATHS: Array<[string, ModuleName]> = [
  ["/api/twilio/voice", "phone-answering"],
  ["/api/twilio/sms", "inbox"],
  ["/api/email/inbound", "inbox"],
  ["/api/sam", "inbox"],
  ["/api/social/webhook", "front-of-house"],
];

/** The module a request path belongs to, if any. Pure. */
export function moduleOfPath(path: string): ModuleName | null {
  const p = (path || "").toLowerCase();
  for (const [prefix, name] of PATHS) if (p === prefix || p.startsWith(`${prefix}/`)) return name;
  return null;
}

/**
 * The gate the server puts in front of every route (index.ts): a request to a switched-off module's address is answered
 * "not found" before anything reads it. Typed loosely so this file still imports nothing.
 */
export function moduleGate(req: { path: string }, res: { status: (code: number) => { json: (body: unknown) => unknown } }, next: () => void): void {
  const owner = moduleOfPath(req.path);
  if (owner && !moduleOn(owner)) { res.status(404).json({ error: `${MODULE_WORDS[owner]} is switched off on this server.` }); return; }
  next();
}
