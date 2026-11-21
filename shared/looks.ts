/**
 * THE COLOUR MAP: ONE COLOUR FOR EACH KIND OF DOCUMENT AND EACH KIND OF ACTION (L110, the owner 10-23: "people should learn one
 * colour per kind of action or document so they never have to sort"; everything was black and grey). The one place colours
 * are given a meaning: every card, button and panel row on the web (client/src/shell/shell.css holds each tint's light and
 * dark values, each pair at least WCAG AA, 4.5:1) and on the phone (its theme's same tints) takes its colour from here, by a
 * typed look the server puts on the card or the row. Never from a label's words.
 *
 * Documents, by the kind's own definition (server/verticals/realestate/documentKinds.ts `look`, the drafts' DRAFT_LOOKS):
 *   letter    blue     a letter of intent, an addendum, a purchase offer
 *   form      violet   his own forms filled (a lease, a notice), a packet of them
 *   survey    aqua     an availability survey
 *   marketing magenta  a flyer, a marketing package, an offering memorandum, his page
 *   report    green    an owner statement, an opinion of value, a comparison, a snapshot, an activity report
 *   message   orange   an email or a post written for him to send
 * Actions, by what the button does (the tool a next step runs, ACTION_OF_TOOL; a card's own links by their typed icon):
 *   send      orange   sends or approves something that goes out (always waits for his yes first): the colour of a message
 *   fill      violet   fills or drafts a document: the colour of a form
 *   change    blue     changes or records something on file
 *   open      neutral  opens or reads
 * A card's first button is filled in its action's colour (open: the neutral fill), its second is outlined in it: the primary
 * stands out and the second is quieter. A chip's colour says what a document is; a button's colour says what it does.
 * Pure. Shared by both clients' code and the server's.
 */

export const DOC_LOOKS = ["letter", "form", "survey", "marketing", "report", "message"] as const;
export type DocLook = (typeof DOC_LOOKS)[number];

export const ACTION_LOOKS = ["send", "fill", "change", "open"] as const;
export type ActionLook = (typeof ACTION_LOOKS)[number];

/** A tint of the palette (shell.css --tint-<name> and --tint-<name>-fg; the phone's theme.ts tints). */
export type Tint = "blue" | "violet" | "aqua" | "magenta" | "green" | "orange" | "neutral";

/** Each document's tint and icon (the web's Tabler icon names; the phone maps the same names to its own set). */
export const DOC_LOOK: Record<DocLook, { tint: Tint; icon: "file-text" | "forms" | "table" | "photo" | "chart-bar" | "mail" }> = {
  letter: { tint: "blue", icon: "file-text" },
  form: { tint: "violet", icon: "forms" },
  survey: { tint: "aqua", icon: "table" },
  marketing: { tint: "magenta", icon: "photo" },
  report: { tint: "green", icon: "chart-bar" },
  message: { tint: "orange", icon: "mail" },
};

/** Each action's tint: the primary button of a card is filled in it, a second one outlined in it. */
export const ACTION_LOOK: Record<ActionLook, Tint> = { send: "orange", fill: "violet", change: "blue", open: "neutral" };

/**
 * WHAT EACH TOOL A NEXT STEP RUNS DOES, AS AN ACTION (nextSteps.ts nextCard): by the tool's own name, our identifier, never his
 * words. A tool not named here has no action: its button is neutral.
 */
export const ACTION_OF_TOOL: Readonly<Record<string, ActionLook>> = {
  send_campaign: "send", send_outreach: "send", send_partner_pitch: "send", send_press_release: "send", send_review_requests: "send",
  fill_document: "fill", make_flyer: "fill", make_market_snapshot: "fill", draft: "fill", draft_blog_post: "fill",
  draft_partner_outreach: "fill", draft_press_release: "fill", draft_prospect_message: "fill", draft_rent_link: "fill", draft_review_response: "fill",
  change_record: "change", remember: "change",
  query_records: "open", read_file: "open", open_files: "open", recall: "open", calculate: "open",
};

/** The action a tool's button is, or none. Pure. */
export const actionOfTool = (tool: string | null | undefined): ActionLook | undefined =>
  tool && Object.hasOwn(ACTION_OF_TOOL, tool) ? ACTION_OF_TOOL[tool] : undefined;

/** What a card's link does, by its typed icon (shared/cards.ts links): each opens or downloads. */
export const ACTION_OF_LINK: Record<"file" | "download" | "open" | "deal", ActionLook> = { file: "open", download: "open", open: "open", deal: "open" };
