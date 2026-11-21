/**
 * A BOOKING AND A TASK, EACH ITS OWN STRICT TOOL (the owner's plan 11-02, step 7; the testing lane's ORDER S9 and S10). Every input required,
 * none nullable; a value he did not give is an item left out of its list, never a null and never a made-up value (rule 3). Each runs its
 * record's own op through the one door every change takes (records/change.ts execChangeRecord, its change set and its checks); change_record
 * no longer offers those ops (each marked its tool's own, OpSpec.tool).
 *
 *   book_appointment (S9)  a contact by #id, the day and time he gave, and the deal and the minutes only when said. With no deal: the one deal
 *                          this turn read, else the contact's one deal in play (appointmentBook.ts dealOfBooking). No length is made up.
 *   add_task         (S10) the task in his words, its searches, deals and contacts by #id (lists, empty when none), and when it is due. With
 *                          none: the one search this turn worked, the one deal it read; each link brings the others (taskOps.ts addTask).
 */
import { z } from "zod";
import { defineCapability, type Capability, type CapabilityCtx } from "../define";
import { DATE_PRECISIONS, periodForm } from "../../entities/datePrecision";
import { forClaude } from "../../whichOne";
import { factSlot } from "../../entities/factSlot";
import { APPOINTMENT } from "../../entities/horizontal/appointment";
import { TASK } from "../../entities/horizontal/task";

export const BOOK_APPOINTMENT = "book_appointment";
export const ADD_TASK = "add_task";

/** One op of a record, run through the change door as the tool that owns it now (OpSpec.tool). */
async function runOwnOp(ctx: CapabilityCtx, kind: string, op: string, patch: Record<string, unknown>, byTool: string): Promise<string> {
  const { execChangeRecord } = await import("../../records/change");
  const { recordsFor } = await import("../../verticalModule");
  const out = await execChangeRecord(ctx.biz.id, { kind, op, patch } as never, ctx.said, await recordsFor(ctx.biz.id), { byTool }) as { text?: string };
  return String(out.text ?? "");
}

const BOOK_APPOINTMENT_CAPABILITY = defineCapability({
  name: BOOK_APPOINTMENT,
  label: "Booking it",
  module: "horizontal", crew: "ana",
  catalog: "Use when the owner books an appointment, a tour or a showing for someone.",
  input: {
    contactIds: factSlot(APPOINTMENT, "contactId", "list", undefined, { untold: true }),
    name: factSlot(APPOINTMENT, "customerName", "one", undefined, { untold: true }),
    startsAt: factSlot(APPOINTMENT, "startsAt", "one"),
    dealId: factSlot(APPOINTMENT, "dealId", "list"),
    minutes: factSlot(APPOINTMENT, "durationMin", "list", undefined, { untold: true }),
    service: factSlot(APPOINTMENT, "service", "list"),
    customerPhone: factSlot(APPOINTMENT, "customerPhone", "list"),
    customerEmail: factSlot(APPOINTMENT, "customerEmail", "list"),
    notes: factSlot(APPOINTMENT, "notes", "list"),
  },
  tier: "record",
  why: "Puts it on his book; its confirmation waits for his yes",
  run: async (ctx, input) => {
    // WITH A CONTACT: booked on them, their one open deal linked (else named back). WITH NONE (the desk's ruling 11-02): kept under his
    // words, no contact made by code; the reply says they are not on file and offers to add them (appointmentOps.ts bookOp).
    const { CONTACT_STORE } = await import("../../entities/horizontal");
    const c = input.contactIds.length ? await CONTACT_STORE.get(ctx.biz.id, Number(input.contactIds[0])) : null;
    if (input.contactIds.length && !c) return `There is no contact #${input.contactIds[0]}, so nothing was booked. ${forClaude("find who he means with resolve_entity, then book_appointment with their #id, or with contactIds [] and his words for a person not on file.")}`;
    const patch: Record<string, unknown> = {
      ...(c ? { contactId: c.id, customerName: String(c.facts.name ?? c.label) } : { customerName: input.name.trim() }), when: String(input.startsAt),
      ...(input.dealId.length ? { dealId: input.dealId[0] } : {}), ...(input.minutes.length ? { durationMin: input.minutes[0] } : {}),
      ...(input.service.length ? { service: input.service[0] } : {}), ...(input.customerPhone.length ? { customerPhone: input.customerPhone[0] } : {}),
      ...(input.customerEmail.length ? { customerEmail: input.customerEmail[0] } : {}), ...(input.notes.length ? { notes: input.notes[0] } : {}),
    };
    // Every fact passed is his, typed by the tool's own inputs (provenance, G3.6).
    patch.stated = Object.keys(patch);
    return runOwnOp(ctx, "appointment", "book", patch, BOOK_APPOINTMENT);
  },
});

const ADD_TASK_CAPABILITY = defineCapability({
  name: ADD_TASK,
  label: "Adding it to your list",
  module: "horizontal", crew: "jett", agent: "account_manager",
  catalog: "Use when the owner wants a task or a reminder on his list.",
  input: {
    title: factSlot(TASK, "title", "one"),
    remind: z.boolean(),
    kind: z.enum(["needs_you", "we_do", "manager_only"]),
    platform: factSlot(TASK, "platform", "list"),
    whenSaid: z.array(z.string()),
    sameAsLeadStep: z.boolean(),
    searchIds: z.array(z.number().int()),
    dealIds: z.array(z.number().int()),
    contactIds: z.array(z.number().int()),
    brief: z.array(z.strictObject({
      steps: z.array(z.string()),
      needs: z.string(),
      doneLooksLike: z.string(),
      check: z.enum(["none", "link_loads", "page_has_schema"]),
    })),
    tenancyIds: z.array(z.number().int()),
    propertyIds: z.array(z.number().int()),
    waitsOn: z.array(z.strictObject({
      kind: z.enum(["rent", "repair"]),
      id: z.number().int(),
    })),
    priority: z.enum(["none", "high", "medium", "low"]),
    description: factSlot(TASK, "description", "list"),
    madeFrom: z.array(z.strictObject({
      kind: z.string(),
      id: z.number().int(),
      term: z.string(),
    })),
    due: z.array(z.strictObject({
      day: z.string(),
      precision: z.enum(DATE_PRECISIONS),
    })),
  },
  tier: "record",
  why: "Puts it on his own list; nothing goes out",
  run: async (ctx, input) => {
    const due = input.due[0];
    const when = due ? (due.precision === "day" ? due.day : periodForm(due.day, due.precision)) : null;
    const patch: Record<string, unknown> = {
      title: input.title, remind: input.remind, kind: input.kind, sameAsLeadStep: input.sameAsLeadStep || undefined,
      // A TASK FOR OUR TEAM, WITH ITS BRIEF (the desk's ruling 11-02): its steps, needs, done and the proof's check, as he said them.
      ...(input.brief.length ? { briefSteps: input.brief[0].steps, briefNeeds: input.brief[0].needs, briefDone: input.brief[0].doneLooksLike, briefCheck: input.brief[0].check } : {}),
      ...(input.platform.length ? { platform: input.platform[0] } : {}), ...(input.whenSaid.length ? { whenSaid: input.whenSaid[0] } : {}),
      ...(input.searchIds.length ? { searchId: input.searchIds[0] } : {}),
      ...(input.dealIds.length ? { dealId: input.dealIds[0] } : {}),
      ...(input.contactIds.length ? { contactId: input.contactIds[0] } : {}),
      ...(input.tenancyIds.length ? { tenancyId: input.tenancyIds[0] } : {}), ...(input.propertyIds.length ? { propertyId: input.propertyIds[0] } : {}),
      ...(input.waitsOn.length ? { waitsOn: input.waitsOn[0] } : {}), ...(input.priority !== "none" ? { priority: input.priority } : {}),
      ...(input.description.length ? { description: input.description[0] } : {}), ...(input.madeFrom.length ? { source: input.madeFrom[0] } : {}),
      ...(when ? { when } : {}),
    };
    return runOwnOp(ctx, "task", "add", patch, ADD_TASK);
  },
});

export const RECORD_TOOL_CAPABILITIES: Capability[] = [BOOK_APPOINTMENT_CAPABILITY, ADD_TASK_CAPABILITY];
