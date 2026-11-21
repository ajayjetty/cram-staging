/**
 * THE SIX NOTICES tenant_notice FILLS, as the one list both the tool and its argument form read (a tester's
 * live turn, 10-09: the form said "kind" was any text, so Claude was never shown these six, typed "default",
 * "default_cure" and "default and cure", and gave the work up). Its own file so the form can name them without
 * loading the tool. The late notice and the renewal offer keep their own tools.
 */
export const NOTICE_KINDS = ["rent_increase", "entry_notice", "default_notice", "option_reminder", "estoppel", "move_out"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
export const isNoticeKind = (k: unknown): k is NoticeKind => typeof k === "string" && (NOTICE_KINDS as readonly string[]).includes(k); // parse-only: membership in a typed list, our own keys or ids

/** Each kind with the notice it is, for Claude: the value to pass, then what he calls it. Pure. */
export const NOTICE_KINDS_SAID = "rent_increase (a rent increase), entry_notice (a notice of entry), default_notice (a default and cure notice), option_reminder (a reminder of an option), estoppel (an estoppel certificate), move_out (a move-out letter)";
