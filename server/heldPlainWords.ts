/**
 * EVERY HELD THING IN PLAIN WORDS (the desk, 10-10; his rule of 10-09: the screen says what, never how).
 *
 * A step held for his yes showed its TOOL'S NAME as its title ("Send campaign", "Publish live page") and, for a
 * tool with no words of its own, its ARGUMENTS as written for the tool ("recipient: all_customers; tags: vip").
 * Here each tool that can be held says, from the step's own saved details:
 *   - `title`: what the held thing IS, and who or where it goes when the details say;
 *   - `goes`: what goes, in a sentence or two, for a tool that has no words of its own for that. A tool that
 *     already says what would go (it has a hold note: an email, a text, an outreach, a pitch, a joint offer, the
 *     partners to save) keeps those words.
 *
 * Read wherever a held thing is shown, from the step itself, so one held before this reads the same way. Pure:
 * nothing is read from the records here, so a title can only say what the step itself holds; a number of a
 * record is never put in front of him. No tool's name and no argument's name is in any of these words
 * (server/heldPlainWords.test.ts is the guard).
 */

export type PlainWords = { title: (a: Record<string, unknown>) => string; goes?: (a: Record<string, unknown>) => string };

export const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : text(v) ? [text(v)] : []);
export const yes = (v: unknown): boolean => v === true || (typeof v === "string" && ["true", "yes"].includes(v.trim().toLowerCase())); // parse-only: coercing a typed boolean-ish arg
export const quoted = (v: unknown, most = 80): string => { const s = text(v); return s ? `"${s.length > most ? `${s.slice(0, most).trimEnd()}...` : s}"` : ""; };
export const cap = (s: string): string => (s ? `${s[0].toUpperCase()}${s.slice(1)}` : s);

/** A day and time he gave, as the tool keeps it (2026-10-09T18:00, in his own time), said in words. Not a time: as kept. */
export function whenSaid(v: unknown): string {
  const s = text(v);
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const day = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  // A day alone has no time to say.
  return s.includes("T") ? `${day} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : day; // parse-only: ISO date-time "T"
}

const PLATFORMS: Record<string, string> = { google: "Google", yelp: "Yelp", healthgrades: "Healthgrades", avvo: "Avvo", zillow: "Zillow", facebook: "Facebook", tripadvisor: "Tripadvisor", instagram: "Instagram", linkedin: "LinkedIn", x: "X", twitter: "X", tiktok: "TikTok" };
export const platform = (v: unknown): string => { const s = text(v).toLowerCase(); return PLATFORMS[s] ?? cap(text(v)); };

/** Who a campaign goes to, from what the step holds. */
export function campaignTo(a: Record<string, unknown>): string {
  const tags = list(a.tags);
  if (tags.length) return `everyone tagged ${tags.map((t) => `"${t}"`).join(" or ")}`;
  const r = text(a.recipient);
  if (r && r !== "all_customers") return r;
  return "all your customers";
}

export const PAGE_KINDS: Record<string, string> = { page: "A page", blog: "A blog post", faq: "A questions page", post: "A post", block: "A block for your page", home: "Your home page", website: "Your website draft", any: "A page" };
export const LIVE_KINDS: Record<string, string> = { offer: "An offer", announcement: "An announcement", update: "An update" };
export const EVENT_NOTES: Record<string, string> = { reminder: "A reminder", day_of: "A day-of note", follow_up: "A follow-up" };
export const AUDIENCES: Record<string, string> = { all: "all your customers", recent: "your recent customers", lapsed: "customers who have not been back", regulars: "your regulars" };

export const PLAIN_WORDS: Record<string, PlainWords> = {
  // Each capability's words are on its own declaration (`heldWords`, server/capabilities/), registered as it loads.
  // ── What goes out to people ──
  schedule_send: {
    title: (a) => `A send set for ${whenSaid(a.when) || "a later time"}`,
    goes: (a) => `It goes by itself ${whenSaid(a.when) ? `on ${whenSaid(a.when)}` : "at the time set"}.`,
  },

  // ── What goes up where the public can read it ──
  publish_live_page: {
    title: (a) => `${LIVE_KINDS[text(a.kind).toLowerCase()] ?? "A block"} for your page${quoted(a.title) ? `: ${quoted(a.title)}` : ""}`,
    goes: (a) => [text(a.title), text(a.body)].filter(Boolean).join(": ") || "It goes up on your page, where the public can read it.",
  },

  // ── What goes into his own records (a file's background read, or a step nobody watched, holds these for his yes; Flow 5,
  // 10-14). A change to a record is change_record's now (the horizontal record tools, 10-18): said by the kind and the op the
  // step holds (typed values), never by either's name. ──
  change_record: {
    title: (a) => {
      const p = (a.patch && typeof a.patch === "object" ? a.patch : {}) as Record<string, unknown>;
      const kind = text(a.kind), op = text(a.op);
      if (kind === "contact" && op === "add") {
        const people = Array.isArray(p.people) ? (p.people as Array<Record<string, unknown>>) : [];
        if (people.length > 1) return `${people.length} contacts to add`;
        const name = text(p.name) || text(people[0]?.name);
        return name ? `A contact to add: ${name}` : "A contact to add";
      }
      if (kind === "contact" && op === "update") return "A change to a contact's details";
      if (kind === "contact" && op === "tie") return yes(p.remove) ? `A company no longer tied to a contact` : `${text(p.entity) || "A company"}, tied to a contact${text(p.role) ? ` as ${text(p.role)}` : ""}`;
      if (kind === "contact" && op === "tag") return `${yes(p.remove) ? "A label taken off" : "A label for"} ${list(p.contactIds).length || "some"} ${list(p.contactIds).length === 1 ? "contact" : "contacts"}${list(p.tags).length ? `: ${list(p.tags).map((t) => `"${t}"`).join(", ")}` : ""}`;
      if (kind === "task" && op === "add") return `A task for your Today${quoted(p.title) ? `: ${quoted(p.title)}` : ""}`;
      if (kind === "appointment" && op === "book") return `A booking${text(p.customerName) ? ` for ${text(p.customerName)}` : ""}`;
      return "A change to your records";
    },
    goes: (a) => {
      const p = (a.patch && typeof a.patch === "object" ? a.patch : {}) as Record<string, unknown>;
      const kind = text(a.kind), op = text(a.op);
      if (kind === "contact" && op === "add") {
        const people = Array.isArray(p.people) ? (p.people as Array<Record<string, unknown>>) : [p];
        const one = (x: Record<string, unknown>) => [text(x.name), text(x.phone), text(x.email), text(x.address)].filter(Boolean).join(", ");
        const said = people.map(one).filter(Boolean);
        return said.length ? `Added to your contacts: ${said.join("; ")}.` : "A contact is added to your contacts.";
      }
      if (kind === "contact" && op === "update") {
        const now = [text(p.name) && `name ${text(p.name)}`, text(p.phone) && `phone ${text(p.phone)}`, text(p.email) && `email ${text(p.email)}`, text(p.address) && `address ${text(p.address)}`, text(p.notes) && `a note, ${quoted(p.notes)}`].filter(Boolean);
        return now.length ? `On file now: ${now.join(", ")}.` : "Their details on file are changed.";
      }
      if (kind === "contact" && op === "tie") return yes(p.remove) ? "The tie between them is taken off; both stay in your contacts." : `${text(p.entity) || "The company"} is kept as a contact of its own, tied to the contact both ways.`;
      if (kind === "contact" && op === "tag") return `The contacts ${yes(p.remove) ? "lose" : "get"} the ${list(p.tags).length === 1 ? "label" : "labels"} ${list(p.tags).map((t) => `"${t}"`).join(", ") || "named"}. Nothing is sent.`;
      if (kind === "task" && op === "add") return `${quoted(p.title) || "A task"} goes on your Today${whenSaid(p.when) ? ` for ${whenSaid(p.when)}` : ""}. Nothing is sent.`;
      if (kind === "appointment" && op === "book") return `${text(p.customerName) || "The customer"} is booked${whenSaid(p.when) ? ` for ${whenSaid(p.when)}` : ""}.`;
      return "What it changes is on the card; nothing is sent.";
    },
  },
};

/**
 * A TRADE'S OWN TOOL SAYS ITS WORDS FROM THE TRADE'S FOLDER (Flow 4, 10-14: a lease's terms held from a file read
 * "Something waiting for your yes" with the file's first words). Shared code keeps no trade's words; the trade
 * registers them here as it loads, and they are read like any above.
 */
export function registerPlainWords(tool: string, words: PlainWords): void { PLAIN_WORDS[tool] = words; }

/**
 * WHAT A SCHEDULED STEP WILL BE, as the start of a sentence: the scheduled capability's own held words (its declaration's
 * `heldWords` title), a change to his records, or a piece of work.
 */
export function scheduledThing(action: string): string {
  if (action === "change_record") return "A change to your records";
  const w = PLAIN_WORDS[action];
  return w ? w.title({}) : "A piece of work";
}

/** A held thing with no words of its own here: said as a thing waiting, never by its tool's name. */
export const PLAIN_UNKNOWN = "Something waiting for your yes";
