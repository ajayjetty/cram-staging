/**
 * HIS UPLOADED FILES' DOOR ON A BROKERAGE (the upload contract's kind, entities/horizontal/upload.ts; registered by this
 * trade, 10-18: naming a file by the trade's own kinds is a brokerage's): query_records lists and finds them (by their
 * original name, his own name for them, their kind, the building they are filed under), query_records counts them; they are
 * named (op name) and filed (op file) by their own ops (uploadOps.ts); which belong together is a view (uploadViews.ts). A
 * file keeps its original name on screen. Taking one off is done on the Knowledge screen, where he sees it first.
 */
import type { DoorOverlay } from "../../../records/doors";
import { UPLOAD } from "../../../entities/horizontal/upload";
import type { OpSpec, Patch } from "../../../records/types";
import type { FileKind } from "../../../fileKind";
import { REAL_ESTATE_FILE_KIND_PLURAL, REAL_ESTATE_FILE_KIND_SAID } from "../fileKinds";
import { UPLOAD_OPS } from "./uploadOps";
import { UPLOAD_VIEWS } from "./uploadViews";

/** A kind of file in a few words, from its stored name; "" for one not known (fileKinds.ts). Pure. */
const kindSaid = (kind: unknown): string => (typeof kind === "string" ? REAL_ESTATE_FILE_KIND_SAID[kind as FileKind] ?? "" : "");

/** "a rent roll, a lease and a brochure". Format only. Pure. */
const listSaid = (items: string[]): string => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/**
 * WHAT EACH CHANGE TO A FILE DID, IN HIS WORDS (the owner's test, 10-19: "RetailReport3.pdf 1 change · file · changed";
 * records/types.ts OpSpec.said): from the op's own typed patch, the card's one line.
 */
const UPLOAD_SAID: Record<string, (o: { label: string; patch: Patch; held: boolean }) => string> = {
  name: ({ label, patch }) => (kindSaid(patch.kind) ? `${label} saved as ${kindSaid(patch.kind)}` : `${label} saved`),
  name_each: ({ label, patch }) => {
    // THE SAME KIND SAID ONCE, COUNTED (L70: "5 files saved as a market report, a market report, ..."): each stored kind once, in the
    // order first named, with how many; all of one kind is "5 market reports saved".
    const files = Array.isArray(patch.files) ? patch.files : [];
    const order: string[] = [];
    const counts = new Map<string, number>();
    for (const f of files) {
      const k = String((f as { kind?: unknown })?.kind ?? "");
      if (!kindSaid(k)) continue;
      if (!counts.has(k)) order.push(k);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const said = order.map((k) => (counts.get(k)! === 1 ? kindSaid(k) : `${counts.get(k)} ${REAL_ESTATE_FILE_KIND_PLURAL[k as FileKind] || kindSaid(k)}`));
    if (order.length === 1 && counts.get(order[0])! === files.length && files.length > 1) return `${said[0]} saved`;
    return said.length ? `${label} saved as ${listSaid(said)}` : `${label} saved`;
  },
  file: ({ label, patch }) => {
    const where = typeof patch.address === "string" && patch.address.trim()
      ? `filed under ${patch.address.trim()}${typeof patch.city === "string" && patch.city.trim() ? `, ${patch.city.trim()}` : ""}`
      : patch.dealId ? "filed with its deal" : patch.propertyId ? "filed under its building" : "";
    const named = typeof patch.label === "string" && patch.label.trim() ? `named ${patch.label.trim()}` : "";
    return `${label} ${[named, where].filter(Boolean).join(" and ") || "filed"}`;
  },
};

/** The upload ops, each with its plain line. */
const OPS_SAID: Record<string, OpSpec> = Object.fromEntries(
  Object.entries(UPLOAD_OPS).map(([name, spec]) => [name, UPLOAD_SAID[name] ? { ...spec, said: UPLOAD_SAID[name] } : spec]),
);

export const UPLOAD_DOOR: DoorOverlay = {
  entities: [UPLOAD.name],
  // 2.10 A: no chat tool files one: his upload on the screen or in the chat's attach (routers.ts addDocument), an email's attachment.
  madeBy: { by: "none", why: "his own upload (routers.ts addDocument), an email attachment, or a file code wrote in a turn" },
  plural: "uploaded files",
  synonyms: ["upload", "his file", "attachment", "file he sent"],
  display: ["fileName", "label"],
  withhold: {
    update: "a file is named by op name and filed by op file",
    remove: "a file he uploaded is taken off on the Knowledge screen, where he sees it first",
  },
  ops: OPS_SAID,
  views: UPLOAD_VIEWS,
};
