/**
 * EMAIL A DEAL'S LETTER (B3, the owner's build-1030): the draft and its held send in one call; code does every step from records
 * (server/verticals/realestate/emailLetter.ts). Claude passes the deal, the person by #id, and a line of his own words if he said one.
 */
import { z } from "zod";
import { defineCapability, type Capability } from "../../../capabilities/define";
import { brokerageRun } from "./call";

export const EMAIL_LETTER = "email_letter";

const EMAIL_LETTER_CAPABILITY = defineCapability({
  name: EMAIL_LETTER,
  label: "Emailing the letter",
  module: "realestate",
  catalog: "Use when the owner wants a deal's letter (LOI or offer) emailed to someone.",
  input: {
    dealId: z.number().int().positive(),
    toContactId: z.number().int().positive(),
    documentId: z.number().int().positive().optional(),
    note: z.string().optional(),
  },
  tier: "draft",
  why: "Written and held for the owner's yes; nothing leaves until he says so",
  run: async (ctx, input) => brokerageRun(ctx, input, async () => {
    const { emailLetter } = await import("../emailLetter");
    const out = await emailLetter(ctx, input as never);
    // Where it stands, said by code (2.6 B1): held on his list for his yes (the held send's own task, answered on Today), not held and
    // why, or refused before anything was held.
    return out.status === "refused" ? (out.refused ?? out.said) : out.said;
  }),
});

export const EMAIL_LETTER_CAPABILITIES: Capability[] = [EMAIL_LETTER_CAPABILITY];
