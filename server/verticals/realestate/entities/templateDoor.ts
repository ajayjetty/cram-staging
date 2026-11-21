/**
 * HIS OWN FORMS' DOOR (the form contract's kind, entities/template.ts; was read only on the lead's side, 10-18; the old
 * list_templates and rename_template rebuilt on the descriptions). query_records kind template finds a form by his words (a
 * lead's agreement and every fill take a form by its #id), view forms lists them as his Forms screen does (the kind, the
 * file, how many of its blanks fill from a deal); its ops (templateOps.ts) file an upload as his form, file one again as
 * another kind, rename it and name its blanks. A form is taken off on its own screen.
 */
import { optionalRead } from "../../../notRead";
import type { DoorOverlay } from "../../../records/doors";
import type { ViewSpec } from "../../../records/types";
import type { ListCard } from "../../../../shared/cards";
import { agentTypeFor } from "../../../../shared/workOwners";
import { shownZone } from "../../../timezone";
import { forClaude } from "../../../whichOne";
import { replyWithCard } from "../cardText";
import { templateKindsSaid, templatesOf } from "../docWork";
import { TEMPLATE, TEMPLATE_KIND } from "./template";
import { TEMPLATE_OPS } from "./templateOps";

const when = (at: Date | string | null | undefined, tz: string): string => {
  const d = at ? new Date(at) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...shownZone(tz) }) : "";
};

/** His forms as the Forms screen lists them, each with its #id: a fill, a rename or a check names it by that id. */
async function forms(businessId: number, tz: string): Promise<{ text: string }> {
  const all = await templatesOf(businessId);
  // What is true (A5 on the bridge, 10-06): a Word form he sends is filed once he says which kind it is.
  if (!all.length) return { text: `No forms on file yet. Send me your Word form in the conversation and say what kind it is (a letter of intent, a purchase offer, a notice, an estoppel), and I file it as your form; or add it on the Forms page.` };
  const waiting = (await (await import("../docWork")).unfiledWordUploads(businessId).catch((e) => optionalRead("unfiledWordUploads (an empty answer is used in its place)", e) ?? null)) ?? [];
  const card: ListCard = {
    kind: "list",
    title: `${all.length} form${all.length === 1 ? "" : "s"} on file`,
    rows: await Promise.all(all.map(async (t) => {
      const ph = Array.isArray(t.placeholders) ? (t.placeholders as Array<{ field?: string | null }>) : [];
      // HOW MANY HIS RECORDS FILL, BY THE FILL RUN DRY (L147): never the blanks merely placed on a field.
      const fills = ph.length ? await (await import("../loiWork")).formFillsNow(businessId, t.id).catch((e) => optionalRead("formFillsNow (an empty answer is used in its place)", e) ?? null) : null;
      return {
        name: t.name,
        // What it is and when, in his words: never its file name (L137, rule 9).
        meta: `${TEMPLATE_KIND[t.kind] ?? t.kind} · updated ${when(t.updatedAt, tz)}`,
        // A form whose blanks were never read is said as that, never "no blanks" (the test lane's Flow 5, 10-15).
        right: fills ? fills.said : ph.length ? `${ph.length} blanks; none filled from a deal yet` : (t as { checkedAt?: unknown }).checkedAt ? "no blanks" : "not read yet",
      };
    })),
    total: all.length,
    rightLabel: "fills",
    links: [{ label: "Knowledge", link: "/app/knowledge", icon: "open" }],
    // A Word file of his not filed as a form yet is named, so a form used from an upload is never missing from the list (L137).
    note: `${waiting.length ? `${waiting.length} Word file${waiting.length === 1 ? "" : "s"} not filed as a form yet: ${waiting.slice(0, 3).map((u) => `"${u.fileName}"`).join(", ")}. ` : ""}Name one to draft on it, or to rename it.`,
    agent: agentTypeFor("template_saved"),
  };
  const lines = [
    `**${all.length} form${all.length === 1 ? "" : "s"} on file:**`,
    ...card.rows.map((r, i) => `- #${all[i].id} ${r.name} · ${r.meta}`),
    ...(waiting.length ? [`Word files not filed as a form: ${waiting.slice(0, 5).map((u) => u.fileName).join("; ")}.`] : []),
    "", card.note!,
  ];
  return { text: replyWithCard(card, lines) ?? lines.join("\n") };
}

const TEMPLATE_VIEWS: Record<string, ViewSpec> = {
  forms: {
    one: false,
    describe: "his forms as the Forms screen lists them: each one's kind, its file, and how many of its blanks fill from a deal",
    example: { say: "what forms do I have?" },
    run: async (biz, _row, _args, ctx) => forms(biz, ctx.tz),
  },
};

export const TEMPLATE_DOOR: DoorOverlay = {
  entities: [TEMPLATE.name],
  // His forms are read by Claude to find the one a letter is filled on: not printed under the reply (R1 P1 10); the card stays.
  quietRead: true,
  plural: "forms",
  synonyms: ["his form", "template", "representation agreement form", "listing agreement form"],
  display: ["name", "kind"],
  withhold: { update: "a form is filed, renamed and checked by its own ops", remove: "a form is taken off on its own screen" },
  ops: TEMPLATE_OPS,
  views: TEMPLATE_VIEWS,
};
