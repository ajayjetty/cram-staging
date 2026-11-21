/**
 * A CAPABILITY: ONE WAY TO DECLARE A REAL-WORK TOOL (the new system's Part 9; step 4 of the rewrite, 10-18).
 *
 * Real work is work that is not a plain record change: draft a letter, fill a packet, make a flyer, email a document,
 * send what he said yes to. Each is declared once, here, with defineCapability, and everything else about it is made from
 * that declaration: the tool's schema the model reads and the check of its call (both from `input`), its step line
 * (`label`), how much the owner is asked (`tier`), its job's line (`catalog`, the job pick's), who signs it
 * (`crew`), the check that holds it when which deal is his to confirm (`holdsWhen`), and how a held step of it reads
 * (`heldWords`). No other file lists its name.
 *
 * A record is never retyped in an input: it is named by its #id through ref(kind), made from the record descriptions
 * (the registry checks every ref against this business's kinds when its capabilities are put together).
 *
 * THE THREE TIERS (Part 10). record: runs at once, changes only his own records. draft: runs at once and makes something
 * for him to read; nothing leaves. outbound: something reaches a person outside the firm, so it never goes on the call
 * itself; how it waits for his yes is its `approval`, one of the paths that already exist:
 *   - "prepares": its run writes what would go (recipients, words, attachment) as a held message and sends nothing; it
 *     goes only when he releases it;
 *   - "releases": it IS his yes reaching a held message by its #id; it runs only on his own message in the conversation
 *     (never a goal step, a play, a schedule, the autopilot or an outside call);
 *   - "held": the call itself is held under Waiting for you and runs only on his yes to it (band 3).
 * Pure declarations: nothing here reads the database or calls a model.
 */
import { z } from "zod";
import { registerStepLabel } from "../../shared/stepLabels";
import { registerBand, type BandRow } from "../../shared/bands";
import { registerActionAgent, registerActionRoute } from "../../shared/actionAgents";
import { registerTerminalApproval } from "../../shared/approvals";
import { CREW, type CrewMemberId } from "../../shared/crew";
import { registerHoldWhen, type HoldWhen } from "../holdNotes";
import { waitsForHisYes, type Effect } from "../../shared/gatedActions";
import { registerHeldTitle } from "../heldSteps";
import type { PendingConfirmation } from "../routers";
import type { GoalIntent } from "../growthLoop";
import { registerPlainWords, type PlainWords } from "../heldPlainWords";

export type Tier = "record" | "draft" | "outbound";
/** A Game Plan play's tool (drizzle/schema.ts strategy items' `tool`). */
export type PlayTool = "receptionist" | "reviews" | "reviewRequests" | "campaigns" | "geo" | "social" | "microsite" | "ads";
export type Approval = "prepares" | "releases" | "held";

/** The business the work is for, and what the turn knows of it. `said` is his own sentence, "" for a step nobody watched. */
export type CapabilityCtx = {
  biz: { id: number; name: string } & Record<string, unknown>;
  userId?: number;
  said: string;
  /** The step's own words standing in for his message on a step nobody watched. */
  brief?: string;
  tz?: string | null;
  /** Claude's own call in the turn (not a saved step, a goal step or a schedule): what it states it was told is checked. */
  claudeCall?: boolean;
  /** A scheduled run: the work skips its own feed line, the scheduler posts one. */
  silent?: boolean;
  /** It runs on his yes to a step he was shown (a held step, approved): the run may then do what it held before. */
  approved?: boolean;
  /** The waiting item his yes answered (aiTasks), when it runs on his yes to one: what an action logs as approved. */
  heldTaskId?: number;
};

/**
 * What a run answers: its words, a refusal said to Claude (nothing was done), or its words with a send for him to confirm
 * (the one confirmation the chat shows with who it goes to: review requests, a campaign, a scheduled send to everyone).
 */
import type { ToolResult } from "./result";
export type CapabilityOut = string | { refused: string } | { note: string; pending: PendingConfirmation };
/** What a run returns: today's answer, or the one result shape (result.ts, batch A: answer, data, next). */
export type RunOut = CapabilityOut | ToolResult;

/** What the old door's work functions answer (routers.ts ExecResult) as a capability's words: a confirmation he presses is handed on. Pure. */
export function answered(r: string | { note?: string; pending?: PendingConfirmation }): CapabilityOut {
  return typeof r === "string" ? r : r.pending ? { note: r.note ?? "", pending: r.pending } : (r.note ?? "");
}

// ── ref(kind): a record by its #id, made from the descriptions ─────────────────────────────────────────────────────

/** Each ref's kind, by its zod definition object (a describe or an optional keeps the same definition inside). */
const REF_KIND = new WeakMap<object, string>();

/** A record's #id as Claude typed it: 12 or "#12" is 12; anything else is left for the form to refuse. parse-only: our own #n id form. */
const idOf = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  const t = v.trim();
  const digits = t.startsWith("#") ? t.slice(1) : t;
  return digits && digits.split("").every((c) => c >= "0" && c <= "9") ? Number(digits) : v;
};

/**
 * A record by its #id: `ref("deal")`, or `ref("deal?")` when the call may leave it out (the tool then lists the records it
 * could mean, with their ids, and does nothing). `say` adds what this record is to this capability. The kind is checked
 * against the business's own kinds by the registry; the model is told the #id comes from query_records of that kind.
 */
export function ref(kind: string, say?: string): z.ZodType<number | undefined> {
  const optional = kind.endsWith("?");
  const name = optional ? kind.slice(0, -1) : kind;
  const id = z.preprocess(idOf, z.number().int().positive());
  REF_KIND.set((id as unknown as { _zod: { def: object } })._zod.def, name);
  const told = `${say ? `${say}. ` : ""}The ${name}'s #id from a tool's result; never its name.${optional ? " Without it nothing is done: the ones it could be are listed with their ids." : ""}`;
  return (optional ? id.optional() : id).describe(told) as z.ZodType<number | undefined>;
}

/**
 * A CLIENT BY #ID, OR AS HE SAID IT WHEN IT IS NOT ON FILE (DECISIONS 1dh): two fields, one generated form, for a tool that takes the
 * client as its record. Both are required lists, as the owner's strict forms take every input (11-02; DECISIONS 1dh-b): clientId is
 * [the contact's #id] or empty; clientSaid is [the client's name as he said it] or empty. A tool handed only clientSaid does not run: the capability door (registry.ts runCapability) answers that the client is not
 * on file, as data, with new_client as the next step. No word is read: the name said is handed on as typed data.
 */
const CLIENT_SAID = new WeakMap<object, string>();
export function clientRef(say?: string): { clientId: z.ZodArray<z.ZodType<number | undefined>>; clientSaid: z.ZodArray<z.ZodString> } {
  // No handwritten description (the instructions ratchet, counts only go down): its name and its type say it.
  const clientSaid = z.array(z.string().trim().min(1)).max(1);
  CLIENT_SAID.set((clientSaid as unknown as { _zod: { def: object } })._zod.def, "clientId");
  // A list of one or none, not ref("contact?"): the door answers a missing client itself (not on file, or the form's refusal), it lists no candidates.
  return { clientId: z.array(ref("contact", say)).max(1), clientSaid };
}
/** A tool's client fields made by clientRef, by its input's shape: [the said field, its #id field]. Pure. */
export function clientFieldsOf(shape: z.ZodRawShape): Array<{ said: string; id: string }> {
  return Object.entries(shape).flatMap(([k, v]) => {
    const id = CLIENT_SAID.get((v as unknown as { _zod?: { def?: object } })._zod?.def ?? {});
    return id ? [{ said: k, id }] : [];
  });
}

/** A ref field's kind, or undefined when the field is no ref (its own schema, not inside wrappers). Pure. */
export function refKindOf(s: unknown): string | undefined {
  const def = (s as { _zod?: { def?: object } } | null)?._zod?.def;
  return def ? REF_KIND.get(def) : undefined;
}

const FACT_TIE = new WeakMap<object, { kind: string; fact: string }>();
/**
 * A FIELD TIED TO A CONTRACT FACT BY ITS REGISTRY KEY (item 2.11): `factOf("market_listing", "rentMin", z.number())`. Its description is
 * generated from that fact's describe (router/describe.ts); the tie is typed, never a name match (rule 4). The schema is unchanged.
 */
export function factOf<T extends z.ZodTypeAny>(kind: string, fact: string, schema: T): T {
  const def = (schema as unknown as { _zod: { def: object } })._zod.def;
  FACT_TIE.set(def, { kind, fact });
  return schema;
}
/** A field's tie to a contract fact, or undefined (its own schema). Pure. */
export function factTieOf(s: unknown): { kind: string; fact: string } | undefined {
  const def = (s as { _zod?: { def?: object } } | null)?._zod?.def;
  return def ? FACT_TIE.get(def) : undefined;
}

/** Every kind an input refers to by ref, walking optional, array, object, union and pipe forms. Pure. */
export function refKinds(shape: z.ZodRawShape): string[] {
  const out = new Set<string>();
  const walk = (s: unknown): void => {
    const def = (s as { _zod?: { def?: Record<string, unknown> } } | null)?._zod?.def;
    if (!def) return;
    const kind = REF_KIND.get(def);
    if (kind) { out.add(kind); return; }
    switch (def.type) {
      case "optional": case "nullable": case "default": case "prefault": case "readonly": case "nonoptional": walk(def.innerType); break;
      case "array": walk(def.element); break;
      case "object": for (const v of Object.values((def.shape ?? {}) as Record<string, unknown>)) walk(v); break;
      case "union": for (const o of (def.options ?? []) as unknown[]) walk(o); break;
      case "pipe": walk(def.in); walk(def.out); break;
      case "record": walk(def.valueType); break;
    }
  };
  for (const v of Object.values(shape)) walk(v);
  return Array.from(out);
}

/**
 * A CHOICE THAT TAKES THE OBVIOUS SPELLINGS OF ITS OWN WORDS (New feature 62, kept from the old forms): what Claude typed is
 * trimmed and lower-cased, its spaces and hyphens become the choice's underscore, and `also` maps other spellings of the SAME
 * choice. It reads the typed argument alone, never his sentence; a word that is none of them is refused with the choices named.
 */
export function choice<const T extends readonly [string, ...string[]]>(choices: T, also: Record<string, T[number]> = {}) {
  const spelled = (v: unknown): unknown => {
    if (typeof v !== "string") return v;
    const t = v.trim().toLowerCase().split(" ").filter(Boolean).join("_").split("-").join("_");
    if (!t) return undefined;
    // parse-only: a typed value checked against its choices
    if ((choices as readonly string[]).includes(t)) return t;
    return Object.prototype.hasOwnProperty.call(also, t) ? also[t] : v;
  };
  return z.preprocess(spelled, z.enum(choices).optional()).optional();
}

// ── The declaration ──────────────────────────────────────────────────────────────────────────────────────────────

export type CapabilitySpec<S extends z.ZodRawShape> = {
  /** The tool's name: plain words, snake_case, unique across every module. */
  name: string;
  /** The step line while it works, in his words ("Drafting the letter"); never a tool's name. */
  label: string;
  /** "horizontal" (every business has it) or the trade module's id (only that trade's businesses have it). */
  module: string;
  /** Who signs the work: required for a horizontal capability, never for a trade's. */
  crew?: CrewMemberId;
  /** Its job's line, the one place for it: its tool's description opens with it (server/router/describe.ts). */
  catalog: string;
  /** DELETED in 2.11 (read by nothing: the tool's description is generated from this declaration, router/describe.ts); optional only
   *  until each owner's capability files drop theirs. */
  describe?: string;
  /** Its inputs, typed; every record by ref(kind). */
  input: S;
  tier: Tier;
  /** How an outbound capability waits for his yes (above); required for outbound, never for the others. */
  approval?: Approval;
  /**
   * It spends the firm's money (a paid lookup): held for his yes like a send, whatever its tier (band 3, spendsMoney). It
   * reaches nobody, so it is no outbound.
   */
  spends?: true;
  /**
   * It runs only on his own words in the conversation (or his yes to a held step, which carries them), never on a goal
   * step, a play, a schedule, the autopilot or an outside call, and it is never set for later. A "releases" capability is
   * always so; this says it of another.
   */
  onlyOnHisWords?: true;
  /** It writes nothing: the owner's words for what it reads ("the letter of intent"). Reads run side by side and are open from outside unless insideOnly. */
  reads?: string;
  /**
   * Its writes are not checked by the move witness around a call (chatRouter.ts): a ranking can switch which client is in
   * hand, which the witness cannot see, so it read "NOTHING MOVED" on runs that did their work (Bug 29).
   */
  unwatched?: true;
  /**
   * THE ANSWER'S SHAPE (the owner's yes, 11-05): a strategy step (a comparison, a market read, a sum) keeps a short written answer with
   * figures from code. A turn whose tools only read or work on his records answers in one typed line (oneLayer.ts note `line`), the facts
   * printed once, in the card. Read from the tool that ran, never from the question's words (rule 4).
   */
  answers?: "strategy";
  /** A read open only inside the app, never from outside (mcp.ts): the outside list never had it. Only with `reads`. */
  insideOnly?: true;
  /**
   * IT READS WHAT A MARKET REPORT'S READING WRITES (2.7, the desk's 1eg-f): the spaces and listings a report puts on file. While a reading of
   * a report sent WITH THIS MESSAGE runs, this job is not run now: his message waits for that reading and runs again when it ends
   * (chatRouter.ts, the wait after Claude's calls; queuedTurns.ts `after`). Declared, typed; no word of his decides it.
   */
  afterReports?: true;
  /** It runs behind the conversation; `again`: a restart may start it again (it writes nothing twice); `card`: its result brings its paper's card. */
  slow?: { again?: true; card?: true };
  /** Instead of `slow`, for a capability whose call says which of its works it runs: that work's `slow`, or undefined to run in the turn. */
  slowFor?: (input: z.infer<z.ZodObject<S>>) => { again?: true; card?: true } | undefined;
  /** What it would only have said, asked in the turn before a slow run is sent off (which deal, which form): text, or null to start. */
  askFirst?: (ctx: CapabilityCtx, input: z.infer<z.ZodObject<S>>) => Promise<string | null>;
  /**
   * THE PARTS OF ITS REQUEST CARRIED INTO THE CALL THAT ANSWERS AN ASK (FIX4 C; the plan 11-02, step 3: "a refused part of a request is never
   * carried into later calls"): its top-level inputs that are what he asked for beyond the work itself (the send asked with a document), by
   * name. Only these are carried (carriedRequest.ts); a line, a blank, a figure or a term never is. None: nothing is carried.
   */
  carries?: string[];
  /**
   * A "held" capability whose asking sentence IS his yes once he has seen the draft (shared/bands.ts sentenceIsTheYes):
   * it is held only when one of `makers` (the tools that make or change its draft) ran in the same turn.
   */
  sentenceIsTheYes?: { makers: string[] };
  /** Held for his yes when the records say so (holdNotes.ts), with the line its waiting item shows. */
  holdsWhen?: { check: HoldWhen; title: string };
  /**
   * The reason his band says, in plain words: what this one does that makes it ask him this much (shared/bands.ts `why`).
   * Without it the tier's own words are said.
   */
  why?: string;
  /** Which of its crew's agent types signs it (shared/crew.ts), when not the crew's first. Horizontal only. */
  agent?: string;
  /** How a step of it held for his yes reads on Today, figures first, from the call's own arguments (heldPlainWords.ts). */
  heldWords?: PlainWords;
  /**
   * Where its work can be opened on the web (a page's path), for a done step's link (shared/actionAgents.ts ACTION_ROUTE);
   * `opens`: the words of the run report's "Open" row, when the run report offers one (runReport.ts).
   */
  page?: { link: string; opens?: string };
  /** The question it answers as he would ask it, with no name in it: offered on the phone for a read he has never used. Only with `reads`. */
  tryIt?: string;
  /** The Game Plan play it serves, for a task's lineage; `done`: running it completes the first open play of that tool (businessContext.ts). */
  play?: { tool: PlayTool; done?: true };
  /** The goal the tasks it makes serve (growthLoop.ts GoalIntent), for a task's lineage. */
  goal?: GoalIntent;
  /** The open opportunity types running it finishes, with the run's own words as the outcome (growthLoop.ts recordActionOutcome). */
  resolves?: string[];
  /**
   * What it does for an approved opportunity of this type (growthLoop.ts autoActionFor), its arguments from the opportunity's
   * own record (the #id it was read from, opportunities.refId). Never an outbound one: approving an opportunity prepares, it never sends.
   */
  forOpportunity?: { type: string; args: (ref: { id: number | null }) => Record<string, unknown> };
  /**
   * NOT OFFERED TO CLAUDE (the owner's spec 10-22, a kind's cut-off): off every tool list and the catalog; it still runs for what
   * calls it by name without Claude (a scheduled action saved with it). Absent: offered.
   */
  offered?: false;
  run: (ctx: CapabilityCtx, input: z.infer<z.ZodObject<S>>) => Promise<RunOut | null>;
};

/** Who a document a call makes goes to, typed (0217): a contact by #id, and his own line for the email when he said one. */
export type SendAsked = { toContactId: number; note?: string | null };
/**
 * Where that send stands once the document is made (jobs.sendStatus): held for his yes, not held (why said), or refused; never sent.
 * `said`: the hold's own result, for Claude; `line`: what he reads of it, made from the typed outcome.
 */
export type SendHeld = { status: "held" | "not_held" | "refused"; documentId: number; heldStepId?: number; heldTaskId?: number; said: string; line: string };

export type Capability = Omit<CapabilitySpec<z.ZodRawShape>, "run" | "askFirst" | "slowFor"> & {
  /** The one form: the model's schema is made from it, and every call is checked against it (unknown fields refused). */
  form: z.ZodObject<z.ZodRawShape>;
  /** How much the owner is asked, from the tier (shared/bands.ts). */
  band: BandRow;
  /** The kinds its input refers to by #id. */
  refs: string[];
  run: (ctx: CapabilityCtx, input: Record<string, unknown>) => Promise<RunOut | null>;
  askFirst?: (ctx: CapabilityCtx, input: Record<string, unknown>) => Promise<string | null>;
  slowFor?: (input: Record<string, unknown>) => { again?: true; card?: true } | undefined;
  carries?: string[];
};

/** Whether this call runs behind the conversation, and how: the call's own (`slowFor`), else the capability's `slow`. Pure. */
export function slowOf(cap: Pick<Capability, "slow" | "slowFor">, input: Record<string, unknown>): { again?: true; card?: true } | undefined {
  return cap.slowFor ? cap.slowFor(input) : cap.slow;
}

/**
 * How much the owner is asked, from the declaration: its tier and how it waits, a paid lookup, his sentence as the yes; the
 * reason is its own `why`, else the tier's words. The one maker of a capability's band. Pure.
 */
export function bandOfSpec(spec: Pick<CapabilitySpec<z.ZodRawShape>, "tier" | "approval" | "why" | "spends" | "sentenceIsTheYes">): BandRow {
  const { tier, approval, why, spends, sentenceIsTheYes: yes } = spec;
  if (spends) return { band: 3, spendsMoney: true, why: why ?? "A paid lookup, so it runs only on the owner's yes. Nobody is approached" };
  if (yes) return { band: 3, sentenceIsTheYes: true, makers: [...yes.makers], why: why ?? "It reaches people outside the firm; the sentence that asks for it is the yes once he has seen the draft" };
  // THE ONE GATED-ACTION POLICY (shared/gatedActions.ts, the owner's 10-23): what reaches outside waits for his yes.
  if (waitsForHisYes({ effect: capabilityEffect(spec) })) return { band: 3, why: why ?? "It reaches people outside the firm, so it runs only on the owner's yes" };
  if (tier === "record") return { band: 1, why: why ?? "It changes only his own records, said with what changed" };
  if (tier === "draft") return { band: 2, why: why ?? "Made for the owner to read first; nothing leaves" };
  if (approval === "prepares") return { band: 2, why: why ?? "What would go is written and held; nothing leaves until he says send it" };
  return { band: 1, why: why ?? "It IS the owner's yes to a message held for it; only that message goes" };
}

/**
 * WHAT A CAPABILITY DOES, FROM ITS DECLARATION (shared/gatedActions.ts): outside for an outbound one that sends itself; internal
 * for one that keeps his records, writes a draft, prepares a send it holds (the send is held), or is his yes to a held one. Pure.
 */
export function capabilityEffect(spec: Pick<CapabilitySpec<z.ZodRawShape>, "tier" | "approval">): Effect {
  return spec.tier === "outbound" && spec.approval !== "prepares" && spec.approval !== "releases" ? "outside" : "internal";
}

/** The agent type a crew member signs work with (shared/crew.ts), for the feed and the goal lines. */
const agentOf = (crew: CrewMemberId, agent?: string): string => {
  const types = CREW.find((c) => c.id === crew)?.agentTypes ?? [];
  // parse-only: membership in the crew's own typed list
  if (agent && !types.includes(agent)) throw new Error(`capability agent ${agent} is not one of ${crew}'s`);
  return agent ?? types[0] ?? "system";
};

/**
 * Declare a capability. The declaration is checked here (what can be checked without a business), and its step line, its
 * band, its crew and its hold check are put where the shared readers find them, by its name. The registry
 * (capabilities/registry.ts) puts each business's capabilities together and checks the rest.
 */
export function defineCapability<S extends z.ZodRawShape>(spec: CapabilitySpec<S>): Capability {
  // parse-only: the declaration's own name, checked for its shape; resolver-ok: a capability's own name checked for its form, not a record
  if (!spec.name || spec.name !== spec.name.toLowerCase() || spec.name.includes(" ")) throw new Error(`capability "${spec.name}": its name is snake_case`);
  if ((spec.module === "horizontal") !== !!spec.crew) throw new Error(`capability ${spec.name}: a horizontal capability names its crew, a trade's names none`);
  if ((spec.tier === "outbound") !== !!spec.approval) throw new Error(`capability ${spec.name}: an outbound capability says how it waits for his yes (approval), no other does`);
  // A DESCRIBE MAY BE EMPTY (DECISIONS 1cc): the tool is then sent with no handwritten description, read by its job line and typed fields.
  if (!spec.label.trim() || !spec.catalog.trim()) throw new Error(`capability ${spec.name}: label and catalog are each said`);
  if (spec.sentenceIsTheYes && spec.approval !== "held") throw new Error(`capability ${spec.name}: only a held capability's sentence is its yes`);
  if (spec.onlyOnHisWords && spec.tier !== "outbound") throw new Error(`capability ${spec.name}: only an outbound capability waits for his own words`);
  if (spec.insideOnly && !spec.reads) throw new Error(`capability ${spec.name}: insideOnly is said only of a read`);
  if (spec.agent && !spec.crew) throw new Error(`capability ${spec.name}: an agent is said only with its crew`);
  if (spec.tryIt && !spec.reads) throw new Error(`capability ${spec.name}: a try-it question is offered only for a read`);
  if (spec.forOpportunity && spec.tier === "outbound") throw new Error(`capability ${spec.name}: an approved opportunity prepares, so no outbound capability runs for one`);
  const band = bandOfSpec(spec as never);
  registerStepLabel(spec.name, spec.label);
  registerBand(spec.name, band);
  if (spec.crew) registerActionAgent(spec.name, agentOf(spec.crew, spec.agent));
  if (spec.holdsWhen) {
    const title = spec.holdsWhen.title;
    registerHeldTitle(spec.name, () => title);
    registerHoldWhen(spec.name, spec.holdsWhen.check);
  }
  if (spec.heldWords) registerPlainWords(spec.name, spec.heldWords);
  if (spec.page) registerActionRoute(spec.name, spec.page.link);
  // What waits for his yes (band 3: held, or a paid lookup) is a terminal approval: the closed list is made from here.
  if (band.band === 3) registerTerminalApproval(spec.name);
  return {
    ...(spec as unknown as Capability),
    form: z.object(spec.input) as unknown as z.ZodObject<z.ZodRawShape>,
    band,
    refs: refKinds(spec.input),
  };
}
