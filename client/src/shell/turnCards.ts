/**
 * A result card, as something the PANEL can show.
 *
 * ## The gap this closes
 *
 * The shell's Conversation rendered no cards at all. Every answer that produced one, a
 * deal list, a document list, a shortlist, a readout, a diff, fell back to the plain
 * text written beside it, and that text is deliberately terse because the card is
 * supposed to be carrying the detail. So the owner got the summary sentence, the rows as
 * markdown bullets, and the link lines running into the last bullet, which is exactly
 * what they reported.
 *
 * Meanwhile the Panel had `kind: "list" | "document" | "stack" | "approval" | "note"` and
 * a full renderer for each, built for precisely these, and nothing ever handed it one.
 *
 * ## Why the card opens the panel rather than rendering in the thread
 *
 * Both surfaces used to render cards, which is how the same list appeared twice in one
 * answer and how a caveat printed on a card printed again underneath it. One home makes
 * that impossible rather than merely guarded against, and the thread keeps its measure: a
 * fourteen-row table squeezed into 720px has to drop columns, while the same table in a
 * 480px panel beside the conversation keeps every one.
 *
 * So the thread gets a HANDLE, what it is, how many, one line, and the panel gets the
 * thing itself.
 */
import type { PanelContent } from "./Panel";
import type { OpenThing } from "@shared/openThing";
import type { ListTable } from "@shared/cards";
import type { ActionLook } from "@shared/looks";
import { actionLookOf, docLookOf } from "@/lib/looks";
import { ACTION_OF_LINK } from "@shared/looks";

/** Anything off a feed row's metadata. Read defensively: this crossed a network. */
type Loose = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const arr = (v: unknown): Loose[] => (Array.isArray(v) ? (v as Loose[]) : []);

/** The cards on a turn, if it has any and they are the shape they claim to be. */
export function cardsOf(metadata: unknown): Loose[] {
  const cards = (metadata as { cards?: unknown } | null)?.cards;
  return arr(cards).filter((c) => typeof c?.kind === "string" && typeof c?.title === "string");
}

/**
 * The first rows of a list card, shown in the thread itself. The card was a title alone,
 * and the row lines are stripped from the prose because the card holds them, so "which
 * deal has the lowest rate", "show me the deals in Burlingame" and "what's waiting on me"
 * all answered with a heading and the answer one click away. Five in the thread; the
 * rest, counted, in the panel.
 */
export const ROWS_IN_THREAD = 5;
/**
 * THE STEPS OF A ONE-TAP CARD (the Next card under an answer, Bug 224): each row with the
 * sentence its tap sends. Null for any other card, which opens as a record to read. A Next
 * card stored before the server marked it (`oneTap`) is known by its shape: titled "Next",
 * with a sentence for every row.
 */
export function oneTapSteps(card: Loose): Array<{ label: string; why: string; say: string; look: ActionLook | null }> | null {
  if (str(card.kind) !== "list") return null;
  const rows = arr(card.rows);
  const actions = arr(card.actions);
  if (!isNextCard(card)) return null;
  // A row with no button of its own is a step waiting on a fact he has to give (the next best
  // action, from the records): shown with what it needs, and not pressable.
  const steps = rows.map((r, i) => ({ label: str(r.name), why: str(r.meta), say: str(actions[i]?.prompt), look: actionLookOf(actions[i]?.look) })).filter((x) => x.label);
  return steps.length ? steps : null;
}

/** The cards that answer a question, opened on the right when nothing made and no deal is. */
const ANSWER_CARDS = new Set(["list", "shortlist", "readout", "diff", "requirement"]);

/**
 * THE CARD THAT OPENS ON THE RIGHT BY ITSELF when a reply arrives (Improvement 4): the list,
 * the readout, the before and after that answered him. NEVER THE NEXT CARD (Bug 275). The Next
 * card is a list too, so a reply with no other card opened IT on the right, as rows with its
 * sentences as bubbles under "Ask about this": the very panel Bug 224 took away from the tap.
 * Its rows are buttons in the conversation; it is not something to read beside it.
 */
export function answerCardOf(cards: Loose[]): Loose | undefined {
  // A card whose change started reading files never opens itself: this chat's files are on the right already (chatReads.ts).
  return cards.find((c) => ANSWER_CARDS.has(str(c.kind)) && !isNextCard(c) && !(Array.isArray(c.reads) && c.reads.length));
}

/**
 * WHAT AN ANSWER OPENS ON THE RIGHT BY ITSELF (Improvement 4; L110): the document it made (a card with a link to our own
 * document page), else the deal it changed (a card's typed `opens`), else the card that answered (answerCardOf). The one
 * choice: the reply's own opening (Conversation.tsx) and the line under the answer that says what is open (panelLine) both
 * read it. Pure.
 */
export type PanelOfAnswer = { kind: "document" | "answer"; card: Loose } | { kind: "deal"; deal: number; card: Loose };
export function panelOf(cards: Loose[]): PanelOfAnswer | null {
  // THE SHAPE OF THE ANSWER (screen-rules M6, the owner 11-04: four blog drafts opened one card about one of them): a list answer of
  // more than one row opens that list, ahead of any one record in it.
  const list = answerCardOf(cards);
  if (list && str(list.kind) === "list" && arr(list.rows).length > 1) return { kind: "answer", card: list };
  const doc = cards.find((c) => Array.isArray((c as { links?: unknown }).links)
    // parse-only: our own document link path
    && ((c as { links: Array<{ url?: string }> }).links).some((l) => typeof l.url === "string" && l.url.includes("/d/")));
  if (doc) return { kind: "document", card: doc };
  // WORK THIS ANSWER STARTED IS WHAT IT OPENS, ahead of anything read on the way (the owner's LOI test 10-26: "4 forms on file" stood on
  // the right while his letter was being made): its card, until the document's own message replaces it.
  const started = cards.find((c) => str(c.kind) === "work" && str(c.state) === "started");
  if (started) return { kind: "answer", card: started };
  for (const c of cards) {
    const id = Number((c.opens as { deal?: unknown } | undefined)?.deal);
    if (Number.isFinite(id) && id > 0) return { kind: "deal", deal: id, card: c };
  }
  const answer = answerCardOf(cards);
  return answer ? { kind: "answer", card: answer } : null;
}

/**
 * THE LINE UNDER AN ANSWER THAT SAYS WHERE ITS FULLER RESULT IS (L110, the owner 10-23: "the user does not know results are in
 * the right panel"): code-written, from what the answer opens (panelOf), never the model's words. Open now: said as open; not
 * open: said as one tap away. Null when the answer opens nothing. Pure.
 */
export function panelLine(p: PanelOfAnswer | null, open: boolean): string | null {
  if (!p) return null;
  const what = p.kind === "deal" ? "The deal this changed" : str(p.card.title) || "The result";
  // WHAT IT IS, NOTHING ELSE (screen-rules M4): the pill's panel icon says where; "On the right:" was filler.
  void open;
  return what;
}

/** A Next card, whether or not every row has its sentence: marked by the server, or known by its shape. */
export function isNextCard(card: Loose): boolean {
  if (str(card.kind) !== "list") return false;
  return card.oneTap === true || (str(card.title) === "Next" && arr(card.rows).length > 0 && arr(card.rows).length === arr(card.actions).length);
}

export function shortRows(card: Loose): { rows: Array<{ name: string; meta: string }>; more: number } {
  if (str(card.kind) !== "list") return { rows: [], more: 0 };
  const rows = arr(card.rows);
  return {
    rows: rows.slice(0, ROWS_IN_THREAD).map((r) => ({ name: str(r.name), meta: [str(r.meta), str(r.right)].filter(Boolean).join(" · ") })),
    more: Math.max(0, rows.length - ROWS_IN_THREAD),
  };
}

/** A card's name that opens with its own count: "4 customers", "1 of 32 deals". Its first character is a digit. Pure. */
export function countsItself(title: string): boolean {
  const first = title.trim().charCodeAt(0);
  return first >= 48 && first <= 57;
}

/**
 * The one line under a card's name in the thread. What it holds, counted, so pressing it
 * is a decision rather than a guess.
 */
export function handleLine(card: Loose): string {
  const n = (v: unknown): number => arr(v).length;
  switch (str(card.kind)) {
    case "list": {
      const total = typeof card.total === "number" ? card.total : n(card.rows);
      // THE COUNT IS SAID ONCE (the owner's screen, 10-10: "4 customers" stood over "4 in the list"). A list that
      // counts itself in its own name ("4 customers", "57 deals") has no second count under it; what it shows of
      // them ("newest 10 shown") is its own line beside this one.
      if (countsItself(str(card.title))) return "";
      // AN EMPTY LIST IS NOT COUNTED (the test lane's night #23, 10-12: "0 in the list" under cards whose own words say
      // what is missing). Its title and note say it; a zero under them is noise.
      // NO "N IN THE LIST" UNDER A LIST (1gb, the owner's agreed rule): the rows are the list; its title says what it is.
      void total;
      return "";
    }
    case "shortlist": {
      // The card's own "fit" count, the one its headline says (Bug 68). This read `matches`,
      // a field the card does not have, so "21 of the 457 fit" sat over "0 matches".
      const fitStat = arr(card.stats).find((s) => str(s.label) === "fit");
      const fit = fitStat ? Number(str(fitStat.value)) || 0 : n(card.properties);
      const out = (card.ruledOut as Loose | undefined)?.total;
      return `${fit} fit${typeof out === "number" && out ? `, ${out} ruled out` : ""}`;
    }
    case "readout": return `${n(card.tiles)} ${n(card.tiles) === 1 ? "figure" : "figures"}`;
    // A drafted document rides on a diff card with no changes and a status ("2 blanks to
    // fill"). "0 changes" said nothing about a letter; its own status says what it is.
    // A letter's rows are its FIELDS, not changes: "10 changes" read as ten edits.
    case "diff": {
      const rows = arr(card.changes);
      const status = str((card.status as Loose | undefined)?.label);
      if (!rows.length) return status;
      if ((card.fill as { current?: unknown } | undefined)?.current) return status || `${rows.length} filled in`;
      // Only a row with a before-value is a change. A survey's "Included" row or a new deal's
      // facts read "1 change" with nothing changed (Bug 71): such a card says its status.
      const edits = rows.filter((r) => str(r.before).trim() !== "").length;
      if (!edits) return status || `${rows.length} ${rows.length === 1 ? "detail" : "details"}`;
      return `${edits} ${edits === 1 ? "change" : "changes"}`;
    }
    case "schedule": return `${n(card.steps)} ${n(card.steps) === 1 ? "step" : "steps"}`;
    case "requirement": return `${n(card.criteria)} ${n(card.criteria) === 1 ? "requirement" : "requirements"}`;
    case "media": {
      const shown = n(card.items);
      return `${shown} ${shown === 1 ? "image" : "images"}`;
    }
    case "draft": {
      const missing = Array.isArray(card.blanks) ? n(card.blanks) : -1;
      const words = typeof card.wordCount === "number" ? `${card.wordCount.toLocaleString()} words` : "Draft";
      // The count of holes leads, because it is the thing that decides whether the
      // owner opens this now or later.
      if (missing > 0) return `${missing} still blank · ${words}`;
      return missing === 0 ? `Nothing blank · ${words}` : words;
    }
    case "outbound": {
      const total = typeof card.total === "number" ? card.total : n(card.to);
      const who = `${total} ${total === 1 ? "person" : "people"}`;
      // The state leads. Whether it has gone is the only thing the owner wants from a
      // one-line summary of something that leaves the building.
      return str(card.state) === "sent" ? `Sent to ${who}` : `Waiting on you · ${who}`;
    }
    case "work": {
      const word = { started: "Running now", queued: "On your list", waiting: "Waiting on you", done: "Done" }[str(card.state)] ?? "Running now";
      const when = str(card.when);
      const steps = n(card.steps);
      return [word, when, steps ? `${steps} ${steps === 1 ? "step" : "steps"}` : ""].filter(Boolean).join(" · ");
    }
    case "blocked": return "Not connected yet";
    default: return "";
  }
}

/**
 * A card as panel content.
 *
 * Every kind lands on `list` or `note`, because those two are what the panel can actually
 * draw. Nothing is invented on the way: a field the card did not carry does not appear,
 * and a kind we have no shape for falls back to its own title rather than to a guess at
 * a layout.
 */
/**
 * WHAT A PANEL MADE FROM A CARD IS (Improvement 4), so the next message can say "it": the
 * document its link names, the deal it opens, or the list or change it shows.
 */
export function cardAbout(card: Loose): OpenThing | undefined {
  const label = str(card.title);
  const deal = Number((card.opens as Loose | undefined)?.deal);
  if (Number.isFinite(deal) && deal > 0) return { type: "deal", id: deal, label };
  for (const l of arr(card.links)) {
    const slug = /\/d\/([A-Za-z0-9_-]+)/.exec(str(l.url) || str(l.link))?.[1];
    if (slug) return { type: "document", slug, label };
  }
  const kind = str(card.kind);
  if (kind === "diff") return label ? { type: "record", label } : undefined;
  if (["list", "shortlist", "readout", "requirement"].includes(kind)) return label ? { type: "list", label } : undefined; // parse-only: a typed card kind enum
  return undefined;
}

export function cardToPanel(card: Loose, onAsk: (s: string) => void): PanelContent {
  const about = cardAbout(card);
  const panel = cardPanel(card, onAsk);
  return about ? { ...panel, about } : panel;
}

function cardPanel(card: Loose, onAsk: (s: string) => void): PanelContent {
  const title = str(card.title);
  const subtitle = str(card.subtitle) || undefined;
  const note = str(card.note) || undefined;
  // The links every kind may carry. Passed through whole: a card whose links the panel
  // drops is a card the owner cannot act on from the one place built for acting.
  const links = arr(card.links)
    .map((l) => ({ label: str(l.label), url: str(l.url) || undefined, link: str(l.link) || undefined, primary: Boolean(l.primary), ...(Object.hasOwn(ACTION_OF_LINK, str(l.icon)) ? { icon: str(l.icon) as keyof typeof ACTION_OF_LINK } : {}) }))
    .filter((l) => l.label && (l.url || l.link));
  const look = docLookOf(card.look);
  const base = { title, subtitle, onAsk, links: links.length ? links : undefined, ...(look ? { look } : {}) } as const;

  switch (str(card.kind)) {
    case "list": {
      // A list's buttons (the growth plan's starts, New feature 19) are sentences to press.
      const starts = arr(card.actions).map((a) => str(a.prompt)).filter(Boolean);
      return {
        ...base,
        kind: "list",
        rows: arr(card.rows).map((r) => ({
          name: str(r.name),
          meta: str(r.meta) || undefined,
          right: str(r.right) || undefined,
        })),
        // Every record as a table, when the card carries one (shared/cards.ts ListTable).
        ...(card.table && typeof card.table === "object" && Array.isArray((card.table as Loose).rows) ? { table: card.table as unknown as ListTable } : {}),
        // The search's other matches, when the answer named the ones it is about: one tap away (shared/cards.ts ListCard.rest).
        ...(card.rest && typeof card.rest === "object" ? { rest: {
          rows: arr((card.rest as Loose).rows).map((r) => ({ name: str(r.name), meta: str(r.meta) || undefined, right: str(r.right) || undefined })),
          ...(Array.isArray((card.rest as Loose).tableRows) ? { tableRows: (card.rest as Loose).tableRows as unknown as ListTable["rows"] } : {}),
        } } : {}),
        // Its records whole, when the card carries them (a campaign's email as written, night #12); else its note.
        body: [str(card.opened), note ?? ""].filter(Boolean).join("\n\n") || undefined,
        ...(starts.length ? { ask: starts } : {}),
      };
    }

    case "shortlist": {
      // THE FITS FIRST, IN RANK ORDER, THEN THE CLOSE ONES, THEN THE RULED OUT IN ONE LINE (the owner, 10-07
      // night: after "what fits Marlowe Gauge?" the panel listed only ruled-out buildings; it read
      // card.matches, a field the card never had, so no fit ever reached it). A card from before `fits`
      // shows the rows its own list holds.
      const place = (r: Loose) => `${str(r.address)}${str(r.town) ? ` · ${str(r.town)}` : ""}`;
      // A card that carries its fits or its close ones counts fits from them alone, [] when none fit (the test lane's W25,
      // 10-16: "0 of 6 fit" over the close ones marked "Fits"); only a card from before either reads its own list.
      const fits = Array.isArray(card.fits) ? arr(card.fits) : Array.isArray(card.close) ? [] : arr(card.properties);
      const out = card.ruledOut as Loose | undefined;
      const outRows = arr(out?.rows);
      const outTotal = typeof out?.total === "number" ? out.total : outRows.length;
      return {
        ...base,
        // A title that is not cut: the verdict in a few words, with the whole sentence under it.
        title: str(card.short) || title,
        body: [str(card.short) ? title : "", note ?? ""].filter(Boolean).join(" ") || undefined,
        kind: "list",
        rows: [
          ...fits.map((m, i) => ({
            name: `${typeof m.rank === "number" ? m.rank : i + 1}. ${place(m)}`,
            meta: str(m.facts) || undefined,
            // Never a colour: a shortlist coloured by rank is a league table, and the rows below the first are not failures.
            right: "Fits",
          })),
          ...arr(card.close).map((m) => ({
            name: place(m),
            meta: [str(m.facts), str(m.misses) ? `Close, not a fit: ${str(m.misses)}` : "Close, not a fit"].filter(Boolean).join(" · "),
            right: "Close",
          })),
          // The ruled out, folded into one line: how many, and every one the card holds with why.
          ...(outTotal ? [{
            name: `${outTotal.toLocaleString("en-US")} ruled out`,
            // Its count is on its own line ("N ruled out"); no "and N more" after the names (1gb).
            meta: outRows.map((r) => `${str(r.name)} (${str(r.why)})`).join("; "),
          }] : []),
          // "Ruled out: 0" is two different sentences. Say which one.
          ...(() => {
            const ro = card.ruledOut as Loose | undefined;
            const untestable = arr(ro?.untestable).map(str).filter(Boolean);
            if (!untestable.length) return [];
            return [{
              name: ro?.total ? `Could not check: ${untestable.join(", ")}` : "Nothing was ruled out",
              meta: ro?.total
                ? "Your listings do not say. Confirm by phone before a tour."
                : `${untestable.join(", ")} could not be checked, your listings do not say. Confirm by phone before a tour.`,
            }];
          })(),
        ],
      };
    }

    case "readout":
      return {
        ...base,
        kind: "list",
        rows: arr(card.tiles).map((t) => ({
          name: str(t.label),
          meta: str(t.sub) || undefined,
          right: str(t.value),
        })),
        body: str(card.line) || note,
      };

    case "diff": {
      // What is missing, as boxes: type the values, press Redraft, and one ordinary
      // sentence goes into the conversation ("Redraft the LOI for X with: Client Sam,
      // Term 5 years"). The model handles it like anything the owner typed.
      const fill = (card.fill ?? null) as { say?: unknown; fields?: unknown; current?: unknown; hints?: unknown } | null;
      const current = (fill?.current && typeof fill.current === "object" ? fill.current : {}) as Record<string, unknown>;
      // What each blank wants (Improvement 16): "Premises: the size in square feet".
      const hints = (fill?.hints && typeof fill.hints === "object" ? fill.hints : {}) as Record<string, unknown>;
      const fillFields = fill
        ? Array.from(new Set([...arr(fill.fields as never).map((f) => str(f)), ...Object.keys(current)])).filter(Boolean)
        : [];
      const fillSay = fill ? str(fill.say as never) : "";
      const blankCount = fill ? arr(fill.fields as never).length : 0;
      // The boxes AND the draft's own Change and Approve, together (the night pictures, 10-13: with both, Approve's list
      // took the boxes' place and the boxes never showed).
      const loop = draftLoop(card, onAsk).controls ?? [];
      return {
        ...base,
        kind: "list",
        rows: arr(card.changes).map((c) => ({
          // A line a tool printed (turnPayload.ts printedIntoCards) has no field: the line is the row.
          name: str(c.field) || str(c.after),
          // Both halves, in one line, because what it WAS is half the point of a diff.
          meta: !str(c.field) ? "" : c.before ? `${str(c.before)} → ${str(c.after)}` : str(c.after),
        })),
        body: note,
        ...(fillFields.length && fillSay ? {
          controls: [...[{
            kind: "fields" as const,
            // Every field on it: the blanks to fill, and each filled one to change.
            label: blankCount ? "Fill what is missing, or change any field" : "Change any field",
            fields: fillFields.map((f) => ({ name: f, placeholder: current[f] != null ? `${f}, now ${str(current[f] as never)}` : hints[f] ? `${f}: ${str(hints[f] as never)}` : `${f} (blank)` })),
            submit: "Redraft",
            onSubmit: (v: Record<string, string>) => {
              const said = fillFields.filter((f) => (v[f] ?? "").trim()).map((f) => `${f} ${v[f].trim()}`);
              if (!said.length) throw new Error("Type in at least one box.");
              onAsk(`${fillSay}: ${said.join(", ")}`);
            },
          }] as NonNullable<PanelContent["controls"]>, ...loop],
        } : loop.length ? { controls: loop } : {}),
      };
    }

    case "schedule":
      return {
        ...base,
        kind: "list",
        rows: arr(card.steps).map((st) => ({
          name: str(st.title),
          meta: str(st.when) || undefined,
          right: str(st.status) || undefined,
        })),
        body: note,
      };

    case "requirement":
      return {
        ...base,
        kind: "list",
        rows: [
          ...arr(card.criteria).map((c) => ({
            name: str(c.label),
            meta: str(c.value) || undefined,
            // The word, not a badge. "Must" and "nice to have" are the only two, and a
            // coloured pill for a two-value field is decoration.
            right: str(c.tone) === "must" ? "Must" : "Nice to have",
          })),
          ...(card.waitingOn ? [{ name: "Waiting on", meta: str(card.waitingOn) }] : []),
        ],
        body: note,
      };

    case "media":
      return {
        ...base,
        kind: "media",
        media: arr(card.items).map((m) => ({
          url: str(m.url),
          kind: str(m.kind) === "video" ? ("video" as const) : ("image" as const),
          label: str(m.label) || undefined,
          alt: str(m.alt) || undefined,
        })).filter((m) => m.url),
        body: note,
      };

    case "draft":
      return {
        ...base,
        kind: "draft",
        body: str(card.body),
        wordCount: typeof card.wordCount === "number" ? card.wordCount : undefined,
        // Preserved as undefined vs [], see the type. Omitted means nobody checked,
        // empty means checked and clean, and the panel says something different for each.
        blanks: Array.isArray(card.blanks)
          ? arr(card.blanks).map((b) => ({ label: str(b.label), why: str(b.why) }))
          : undefined,
        ask: ["What is still blank on this?", "Rewrite this"],
      };

    case "outbound":
      return {
        ...base,
        kind: "outbound",
        state: str(card.state) === "sent" ? "sent" : "held",
        to: arr(card.to).map((r) => ({ name: str(r.name), detail: str(r.detail) || undefined })),
        total: typeof card.total === "number" ? card.total : undefined,
        worthALook: arr(card.worthALook).length
          ? (card.worthALook as unknown[]).map(str).filter(Boolean)
          : undefined,
        sentAt: str(card.sentAt) || undefined,
        body: str(card.preview) || note,
        // The ONLY card whose buttons do something rather than ask something, and even
        // then they are prompts through the ordinary orchestrator and the same gate.
        actions: arr(card.actions).map((a) => ({ label: str(a.label), prompt: str(a.prompt) })).filter((a) => a.label && a.prompt),
        ask: str(card.state) === "sent" ? ["Who did this reach?"] : ["Change the wording", "Who is on this list?"],
      };

    case "work":
      return {
        ...base,
        kind: "work",
        state: str(card.state) || "started",
        body: str(card.line) || note,
        when: str(card.when) || undefined,
        needsYou: str(card.needsYou) || undefined,
        steps: arr(card.steps).map((st) => ({
          title: str(st.title),
          state: str(st.state) || "queued",
          when: str(st.when) || undefined,
        })).filter((st) => st.title),
        ask: str(card.state) === "waiting" ? ["What do you need from me?"] : ["How is this going?"],
      };

    case "blocked":
      return {
        ...base,
        kind: "note",
        body: [
          card.needs ? `Needs ${str(card.needs)}, which is not connected yet.` : "Not connected yet.",
          str(card.wouldDo),
          note,
        ].filter(Boolean).join("\n\n"),
      };

    default:
      return { ...base, kind: "note", body: note ?? "Nothing more to show here." };
  }
}

/* ── previews: what the turn MADE ──────────────────────────────────────────── */

/**
 * The second payload channel, and the shell was ignoring it too.
 *
 * `addTurnPreview` (server/_core/turnPayload.ts) carries the things a turn produced that
 * are not tables: a social post with its image, a flyer, a landing page. The old
 * dashboard has rendered these since they existed (ArtifactPreviews.tsx). The shell read
 * neither channel, so "make me a poster" came back as one sentence and the poster stayed
 * on the server.
 *
 * Nothing new is emitted for this. The data was already on every turn.
 */
export function previewsOf(metadata: unknown): Loose[] {
  const p = (metadata as { previews?: unknown } | null)?.previews;
  return arr(p).filter((x) => typeof x?.kind === "string");
}

const PREVIEW_WORD: Record<string, string> = {
  social_post: "Social post",
  design: "Design",
  microsite: "Landing page",
  website: "Website",
};

/** What the handle says under its name: what it is, and whether it is finished. */
export function previewLine(p: Loose): string {
  const what = PREVIEW_WORD[str(p.kind)] ?? "Made for you";
  if (p.imagePending) return `${what} · still drawing the picture`;
  if (p.imageUrl) return `${what} · with an image`;
  // A page says published only when it is (its own status, the owner's account 10-12: a draft read "published" here
  // while its panel said draft); a draft says so; a website's draft link says draft; an address alone says neither.
  if (p.url) {
    const status = str(p.status);
    if (status === "draft" || (str(p.kind) === "website" && str(p.url).includes("draft="))) return `${what} · draft, only you can open it`; // parse-only: a URL's draft parameter
    if (status === "published" || (str(p.kind) !== "microsite" && str(p.kind) !== "website")) return `${what} · published`;
    if (str(p.kind) === "website") return `${what} · live`;
    return what;
  }
  return what;
}

/**
 * A preview as panel content.
 *
 * An image makes it a `media` panel and the copy rides underneath, because for a social
 * post the picture is what gets judged and the words are what get read second. With no
 * image it is a `note`: printing an empty frame where a picture will be is worse than
 * saying it is still being drawn.
 */
/**
 * THE DRAFT LOOP, in the panel: a Change box and an Approve button on anything made.
 *
 * The owner: "when I say a draft, show up on the right side, and I can approve it". The
 * box sends "<say>: <what they typed>" into the conversation; Approve says its sentence
 * after a confirm. Both are ordinary sentences, so the model and its guards handle them
 * exactly as if typed; nothing here sends or posts by itself.
 */
function draftLoop(card: Loose, onAsk: (s: string) => void, already = 0): Pick<PanelContent, "controls"> {
  const change = (card.change ?? null) as { say?: unknown } | null;
  const approve = (card.approve ?? null) as { label?: unknown; say?: unknown; confirm?: unknown } | null;
  const controls: NonNullable<PanelContent["controls"]> = [];
  if (change && str(change.say as never)) {
    controls.push({
      kind: "text", label: "Change it", placeholder: "make it shorter, change the headline, warmer tone", submit: "Change", multiline: true,
      onSubmit: (v: string) => { if (!v.trim()) throw new Error("Say what to change."); onAsk(`${str(change.say as never)}: ${v.trim()}`); },
    });
  }
  if (approve && str(approve.say as never)) {
    controls.push({
      kind: "button", label: str(approve.label as never) || "Approve",
      ...(str(approve.confirm as never) ? { confirm: str(approve.confirm as never) } : {}),
      onClick: () => onAsk(str(approve.say as never)),
    });
  }
  return controls.length || already ? { controls } : {};
}

/** Change and Approve for a preview, by what it is: a post posts, a page publishes. */
function previewLoop(p: Loose, onAsk: (s: string) => void): Pick<PanelContent, "controls"> {
  const kind = str(p.kind);
  const title = str(p.title) || "it";
  if (kind === "social_post") {
    return draftLoop({
      change: { say: `Change the ${title}` },
      approve: { label: "Post it now", say: "Post it now", confirm: "Posts it to the connected account now, or tells you it is not connected." },
    }, onAsk);
  }
  if (kind === "microsite") {
    // By the page's own status (the realtor, 10-12): a draft publishes, a live page comes down; a turn made before it
    // carried a status offers only the change.
    const status = str(p.status);
    return draftLoop({
      change: { say: `Change the page ${title}` },
      ...(status === "draft" ? { approve: { label: "Publish it", say: `Publish the page ${title}`, confirm: "Puts the page live at its link for anyone." } } : {}),
      ...(status === "published" ? { approve: { label: "Take it down", say: `Take down the page ${title}`, confirm: "Takes the page off the web. You can publish it again." } } : {}),
    }, onAsk);
  }
  if (kind === "design") return draftLoop({ change: { say: "Change the picture on the flyer" } }, onAsk);
  if (kind === "website") {
    // The draft opens on the right; nothing is public until the owner publishes it.
    return draftLoop({
      change: { say: "Change the website: " },
      approve: { label: "Publish it", say: "Publish my website", confirm: "Puts this version live on your website." },
    }, onAsk);
  }
  return {};
}

/** What a made thing's panel is (Improvement 4): the post, design or page, by its id. */
const PREVIEW_TYPE: Record<string, OpenThing["type"]> = { social_post: "post", design: "design", microsite: "page", website: "page" };

export function previewToPanel(p: Loose, onAsk: (s: string) => void): PanelContent {
  const type = PREVIEW_TYPE[str(p.kind)];
  const id = Number(p.id);
  const panel = previewPanel(p, onAsk);
  return type ? { ...panel, about: { type, ...(Number.isInteger(id) && id > 0 ? { id } : {}), label: panel.title } } : panel;
}

function previewPanel(p: Loose, onAsk: (s: string) => void): PanelContent {
  const what = PREVIEW_WORD[str(p.kind)] ?? "Made for you";
  const title = str(p.title) || what;
  if (str(p.kind) === "website" && str(p.url)) {
    // The website itself opens in the panel (Panel frames a page we host); the draft says so.
    const url = str(p.url);
    const draft = url.includes("draft="); // parse-only: a URL's draft parameter
    return {
      title,
      subtitle: draft ? "Draft, not live yet" : "Live",
      kind: "note",
      body: draft ? "Your website draft. Nothing is public until you publish it." : `Live at ${url.split("?")[0]}`,
      links: [{ label: draft ? "Open the draft in a new tab" : "Open the website", url }],
      ask: ["Make the headline shorter", "Use my newest photo at the top", "Make it sound warmer"],
      onAsk,
      ...previewLoop(p, onAsk),
    };
  }
  const image = str(p.imageUrl);
  const body = [
    str(p.text),
    p.imagePending ? "The picture is still being drawn. It appears here when it lands." : "",
    // A page says live only when it is (its own status); a draft says so; an address alone says neither.
    // Said in words; the address opens from the named link below (the screen pass, 10-13: the panel printed it whole).
    p.url ? (str(p.status) === "draft" ? "Draft: only you can open it." : str(p.status) === "published" || str(p.kind) !== "microsite" ? "Live." : "") : "",
    // Said only of a preview that has gone nowhere: one with an address is live, and saying
    // "nothing has been posted" beside it was false (audit category C, 10-06).
    p.url ? "" : "Nothing has been posted or sent.",
  ].filter(Boolean).join("\n\n");
  // The address, by name.
  const opens = p.url ? { links: [{ label: str(p.kind) === "microsite" ? "Open the page" : "Open it", url: str(p.url) }] } : {};

  if (image) {
    return {
      title,
      subtitle: what,
      kind: "media",
      media: [{ url: image, kind: "image", label: str(p.text).slice(0, 90) || undefined }],
      body,
      ...opens,
      ask: ["Change the picture", "Rewrite this"],
      onAsk,
      ...previewLoop(p, onAsk),
    };
  }
  return {
    title,
    subtitle: what,
    kind: "note",
    body,
    ...opens,
    ask: p.imagePending ? ["Rewrite this"] : ["Add a picture to this", "Rewrite this"],
    onAsk,
    ...previewLoop(p, onAsk),
  };
}
