import { backgroundWriteFailed } from "../notRead";
import { isDuplicateRow } from "../_core/dbError";
import { dayOccasion } from "../sendLedger";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, publicPageProcedure, router } from "../_core/trpc";
import { getBusinessByUserId, getBusinessById, createVehicle, getVehiclesByBusinessId, getVehicleById, updateVehicle, deleteVehicle, getVehicleServices, insertVehicleService, getDeclinedServicesByBusiness, getCustomersByBusinessId, insertFeedItem, createInspection, getInspectionsByBusinessId, getInspectionByToken, updateInspection, addInspectionItem, getInspectionItems, updateInspectionItem, getInspectionItemById } from "../db";
import { supportsAuto, extractJsonObject } from "../businessContext";
import { predictNextService, draftServiceReminder, decodeVin } from "../autoService";
import { invokeLLM } from "../_core/llm";
import { ENV } from "../_core/env";
import { draftCampaign } from "../campaigns";
import { sendCampaign } from "../campaignSend";
import { nanoid } from "nanoid";
import { namePossessive } from "../../shared/possessive";

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

// Shared so the on-screen PREVIEW shows byte-for-byte what the draft will contain
// (no divergence between what the owner reads and what actually gets queued).
// SMS variant, short, texty.
function buildWinbackMessage(bizName: string, service: string, price: number | null | undefined, ownerName: string | null | undefined, car: string): string {
  const name = (ownerName || "there").split(" ")[0];
  return `Hi ${name}, it's ${bizName}. A while back we flagged ${service.toLowerCase()} on your ${car} but held off. It's worth taking care of before it gets worse${price ? `, still around $${price}` : ""}. Reply and we'll get you scheduled. 🔧`;
}

// Email variants, a subject + a slightly longer, warmer body for the one customer.
function buildWinbackEmail(bizName: string, service: string, price: number | null | undefined, ownerName: string | null | undefined, car: string) {
  const name = (ownerName || "there").split(" ")[0];
  return {
    subject: `A quick follow-up on your ${car}`,
    body: `Hi ${name},\n\nA little while back we recommended ${service.toLowerCase()} for your ${car}, and you decided to hold off, totally understandable. We wanted to check back in, since putting it off too long can turn into a bigger repair down the road${price ? ` (it's still around $${price})` : ""}.\n\nWhenever you're ready, just reply to this email or give us a call and we'll get you scheduled.\n\nThanks,\n${bizName}`,
  };
}
function buildReminderEmail(bizName: string, car: string, ownerName: string | null | undefined, dueList: string) {
  const name = (ownerName || "there").split(" ")[0];
  return {
    subject: `Your ${car || "vehicle"} is due for service`,
    body: `Hi ${name},\n\nYour ${car || "vehicle"} is coming due for ${dueList}. Staying on top of routine maintenance keeps it running smoothly and helps you avoid a surprise breakdown.\n\nReply to this email or give us a call and we'll find a time that works.\n\nThanks,\n${bizName}`,
  };
}

// Send an already-reviewed follow-up STRAIGHT to the ONE known customer on the
// chosen channel (the owner saw + edited the exact copy in the Garage preview, so
// no Marketer round-trip). Records a campaign for history + a feed item. Honest
// about the not-configured / send-failed cases rather than faking a send.
// THE ONE SEND DOOR (campaignSend.ts), on his press: a customer who asked not to be contacted is never sent to, and the
// campaign is put on file with what the send did (none when the same words had already gone).
async function sendDirect(
  biz: { id: number; name: string; email?: string | null; timezone?: string | null },
  userId: number,
  owner: { id?: number; name?: string | null; phone?: string | null; email?: string | null } | undefined,
  channel: "email" | "sms",
  payload: { subject?: string; body: string },
  title: string,
) {
  const who = owner?.name ?? "this customer";
  let note: string;
  const to = (channel === "email" ? owner?.email : owner?.phone)?.trim() ?? "";
  if (!to) throw new TRPCError({ code: "BAD_REQUEST", message: channel === "email" ? `No email on file for ${who}, add one in Contacts first.` : `No phone number on file for ${who}, add one in Contacts first.` });
  // The words as kept: the subject he saw first, then the body, as every campaign's words are.
  const words = channel === "email" && payload.subject ? `Subject: ${payload.subject}\n\n${payload.body}` : payload.body;
  const r = await sendCampaign(biz, {
    campaign: { make: { name: title, channel, words } }, approval: { by: "pressed", userId }, channel,
    to: [{ to, name: owner?.name ?? null, contactId: owner?.id ?? null }],
    compose: { subject: payload.subject || title, text: () => payload.body, plain: true },
    // THE SAME TEXT TO THE SAME NUMBER GOES ONCE A DAY (Bug 170): a second tap of the button texted the customer twice.
    ...(channel === "sms" ? { occasion: dayOccasion(biz.timezone) } : {}),
  });
  const tried = r.tries[0];
  /** A second tap the same day: the same words had already gone, and nothing was sent (Bug 170). */
  const again = !!(tried?.skipped && tried.already);
  const status: "sent" | "approved" = r.sent > 0 ? "sent" : "approved";
  if (r.refused) note = r.refused;
  else if (r.notConfigured) note = channel === "email" ? "Saved, but email isn't connected yet, nothing was sent." : "Saved. Nothing was texted: texts cannot be sent just now, for a reason on our side.";
  else if (again) note = channel === "email" ? `This same email already went to ${who}, so it was not sent again.` : `This same text already went to ${who} today, so it was not sent again.`;
  else if (r.sent > 0) note = channel === "email" ? `Emailed ${who}.` : `Texted ${who}.`;
  else note = channel === "email"
    ? `Couldn't email ${who}: ${tried?.skipped && tried.success ? "the same email is being sent right now" : tried?.error ?? "send failed"}`
    : `Couldn't text ${who}: ${tried?.skipped && tried.success ? "the same text is being sent right now" : tried?.error ?? "SMS failed"}`;

  if (!again) await insertFeedItem({
    businessId: biz.id, feedType: status === "sent" ? "task_update" : "campaign_draft", agentType: "marketer",
    content: status === "sent" ? `${channel === "email" ? "✉️" : "📲"} ${note}, "${title}"` : `⚠️ ${title}: ${note}`,
    metadata: { link: "/garage" },
  }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return { sent: status === "sent", channel, to, recipientName: owner?.name ?? null, note };
}

export const autoRouter = router({
  // Whether the Auto tools are available for this business (vertical gate).
  status: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    return { supported: !!biz && supportsAuto(biz.industry, biz.vertical) };
  }),

  // Vehicles with their AI-predicted next services + owner name. Sorted so the
  // cars that need attention (overdue) float to the top, the day's call list.
  vehicles: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const [vs, customers] = await Promise.all([getVehiclesByBusinessId(biz.id), getCustomersByBusinessId(biz.id)]);
    const cById = new Map(customers.map((c) => [c.id, c] as const));
    const rows = vs.map((v) => {
      const predictions = predictNextService(v as any);
      const overdue = predictions.filter((p) => p.status === "overdue").length;
      const dueSoon = predictions.filter((p) => p.status === "due_soon").length;
      const owner = v.customerId ? cById.get(v.customerId) : undefined;
      return { ...v, ownerName: owner?.name ?? null, ownerPhone: owner?.phone ?? null, ownerEmail: owner?.email ?? null, predictions, overdue, dueSoon };
    });
    return rows.sort((a, b) => b.overdue - a.overdue || b.dueSoon - a.dueSoon);
  }),

  // Owners to pick from when adding a vehicle (the business's customer list).
  customers: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return (await getCustomersByBusinessId(biz.id)).map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone }));
  }),

  addVehicle: protectedProcedure
    .input(z.object({
      customerId: z.number().optional(),
      // Or create the owner inline (name required) and link the new vehicle to them.
      newCustomer: z.object({ name: z.string().min(1).max(120), email: z.string().email().optional(), phone: z.string().max(32).optional() }).optional(),
      year: z.number().int().optional(), make: z.string().max(64).optional(), model: z.string().max(64).optional(),
      vin: z.string().max(24).optional(), plate: z.string().max(16).optional(), color: z.string().max(32).optional(),
      mileage: z.number().int().optional(), lastServiceMileage: z.number().int().optional(), lastServiceAt: z.date().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      if (!supportsAuto(biz.industry, biz.vertical)) throw new TRPCError({ code: "BAD_REQUEST", message: "Auto tools aren't enabled for this business type." });
      const { newCustomer, ...rest } = input;
      let customerId = input.customerId;
      // Create the owner first if the form supplied a new one. Email/phone are unique
      // per business (DB index), normalize + give a clear error on a duplicate.
      if (newCustomer?.name) {
        const email = newCustomer.email?.trim().toLowerCase() || null;
        const phone = newCustomer.phone?.trim() || null;
        let created: any;
        try {
          created = await (await import("../contacts")).addContact(biz.id, { name: newCustomer.name, email, phone }, { source: "manual" });
        } catch (e) {
          if (isDuplicateRow(e)) throw new TRPCError({ code: "CONFLICT", message: "A customer with this email or phone already exists, pick them from the existing list instead." });
          throw e;
        }
        customerId = created?.id ?? created;
      }
      return createVehicle({ businessId: biz.id, ...rest, customerId, mileageUpdatedAt: input.mileage != null ? new Date() : null } as any);
    }),

  updateMileage: protectedProcedure
    .input(z.object({ id: z.number(), mileage: z.number().int().min(0) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const v = await getVehicleById(biz.id, input.id);
      if (!v || v.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      await updateVehicle(biz.id, input.id, { mileage: input.mileage, mileageUpdatedAt: new Date() } as any);
      return { ok: true };
    }),

  remove: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const v = await getVehicleById(biz.id, input.id);
      if (!v || v.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      await deleteVehicle(biz.id, input.id);
      return { ok: true };
    }),

  history: protectedProcedure
    .input(z.object({ vehicleId: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      const v = await getVehicleById(biz.id, input.vehicleId);
      if (!v || v.businessId !== biz.id) return [];
      return getVehicleServices(biz.id, input.vehicleId);
    }),

  addService: protectedProcedure
    .input(z.object({ vehicleId: z.number(), service: z.string().min(1).max(160), status: z.enum(["completed", "declined", "recommended"]).default("completed"), mileage: z.number().int().optional(), price: z.number().int().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const v = await getVehicleById(biz.id, input.vehicleId);
      if (!v || v.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      // A completed service resets the maintenance clock.
      if (input.status === "completed") await updateVehicle(biz.id, v.id, { lastServiceAt: new Date(), lastServiceMileage: input.mileage ?? v.mileage } as any);
      return insertVehicleService({ businessId: biz.id, ...input, performedAt: new Date() } as any);
    }),

  // Preview a service-reminder BEFORE drafting: who it goes to, on what channel,
  // and the exact text, so the owner can see/edit it in place (transparency).
  previewReminder: protectedProcedure
    .input(z.object({ vehicleId: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const v = await getVehicleById(biz.id, input.vehicleId);
      if (!v || v.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      const customers = await getCustomersByBusinessId(biz.id);
      const owner = v.customerId ? customers.find((c) => c.id === v.customerId) : undefined;
      const predictions = predictNextService(v as any);
      const car = [v.year, v.make, v.model].filter(Boolean).join(" ");
      const dueList = predictions.filter((p) => p.status !== "upcoming").map((p) => p.service).join(", ") || "routine maintenance";
      return {
        recipient: { name: owner?.name ?? null, phone: owner?.phone ?? null, email: owner?.email ?? null },
        vehicleLabel: car,
        defaultChannel: owner?.email ? ("email" as const) : ("sms" as const),
        sms: { message: draftServiceReminder({ customerName: owner?.name, year: v.year, make: v.make, model: v.model, businessName: biz.name, predictions }) },
        email: buildReminderEmail(biz.name, car, owner?.name, dueList),
      };
    }),

  // Send the reviewed reminder STRAIGHT to the vehicle's owner (no Marketer round-
  // trip, the owner already saw + edited the exact text in the preview).
  sendReminder: protectedProcedure
    .input(z.object({ vehicleId: z.number(), channel: z.enum(["email", "sms"]).default("email"), subject: z.string().max(200).optional(), content: z.string().max(4000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const v = await getVehicleById(biz.id, input.vehicleId);
      if (!v || v.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      const customers = await getCustomersByBusinessId(biz.id);
      const owner = v.customerId ? customers.find((c) => c.id === v.customerId) : undefined;
      const predictions = predictNextService(v as any);
      const car = [v.year, v.make, v.model].filter(Boolean).join(" ");
      const dueList = predictions.filter((p) => p.status !== "upcoming").map((p) => p.service).join(", ") || "routine maintenance";
      const previewed = input.channel === "email"
        ? buildReminderEmail(biz.name, car, owner?.name, dueList)
        : { subject: undefined, body: draftServiceReminder({ customerName: owner?.name, year: v.year, make: v.make, model: v.model, businessName: biz.name, predictions }) };
      const body = input.content?.trim() || previewed.body;
      return sendDirect(biz, ctx.user.id, owner, input.channel, { subject: input.subject ?? previewed.subject, body }, `Service reminder: ${car}`);
    }),

  // Draft a personalized service-reminder (goes through Marketer's HITL approval).
  // `content` (optional) lets the owner send the edited text from the preview.
  draftReminder: protectedProcedure
    .input(z.object({ vehicleId: z.number(), content: z.string().max(1000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const v = await getVehicleById(biz.id, input.vehicleId);
      if (!v || v.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      const customers = await getCustomersByBusinessId(biz.id);
      const owner = v.customerId ? customers.find((c) => c.id === v.customerId) : undefined;
      const predictions = predictNextService(v as any);
      const message = input.content?.trim() || draftServiceReminder({ customerName: owner?.name, year: v.year, make: v.make, model: v.model, businessName: biz.name, predictions });
      const id = await draftCampaign(biz.id, { name: `Service reminder: ${[v.year, v.make, v.model].filter(Boolean).join(" ")}`, channel: "sms", words: message });
      await insertFeedItem({ businessId: biz.id, feedType: "campaign_draft", agentType: "marketer", content: `🔧 Drafted a service reminder for ${namePossessive(owner?.name ?? "a customer")} ${[v.year, v.make, v.model].filter(Boolean).join(" ")}, review in Marketer.`, metadata: { link: "/marketer" } }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return { campaignId: id, message };
    }),

  // ── VIN decode (NHTSA, free) ────────────────────────────────────────────────
  decodeVin: protectedProcedure
    .input(z.object({ vin: z.string().min(11).max(20) }))
    .mutation(async ({ input }) => {
      try { return await decodeVin(input.vin); }
      catch (e: any) { throw new TRPCError({ code: "BAD_REQUEST", message: e?.message || "VIN lookup failed." }); }
    }),

  // ── Declined-job win-back (highest-ROI follow-ups) ──────────────────────────
  declined: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const [declined, vehiclesList, customers] = await Promise.all([
      getDeclinedServicesByBusiness(biz.id), getVehiclesByBusinessId(biz.id), getCustomersByBusinessId(biz.id),
    ]);
    const vById = new Map(vehiclesList.map((v) => [v.id, v] as const));
    const cById = new Map(customers.map((c) => [c.id, c] as const));
    // Newest-declined first, so a just-logged one lands at the TOP (not buried).
    return declined
      .slice()
      .sort((a, b) => new Date(/* rule4-ok: a sort key only, never said or stored */ b.performedAt ?? 0).getTime() - new Date(a.performedAt ?? 0).getTime())
      .map((d) => {
        const v = vById.get(d.vehicleId);
        const owner = v?.customerId ? cById.get(v.customerId) : undefined;
        const monthsAgo = d.performedAt ? Math.max(1, Math.round((Date.now() - new Date(d.performedAt).getTime()) / (30 * 86400000))) : null;
        return { id: d.id, service: d.service, price: d.price, monthsAgo, vehicle: v ? { id: v.id, label: [v.year, v.make, v.model].filter(Boolean).join(" ") } : null, ownerName: owner?.name ?? null, ownerPhone: owner?.phone ?? null, ownerEmail: owner?.email ?? null };
      });
  }),

  // Preview a win-back follow-up BEFORE drafting (recipient + channel + exact text).
  previewWinback: protectedProcedure
    .input(z.object({ serviceId: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const declined = await getDeclinedServicesByBusiness(biz.id);
      const d = declined.find((x) => x.id === input.serviceId);
      if (!d) throw new TRPCError({ code: "NOT_FOUND" });
      const v = await getVehicleById(biz.id, d.vehicleId);
      const customers = await getCustomersByBusinessId(biz.id);
      const owner = v?.customerId ? customers.find((c) => c.id === v.customerId) : undefined;
      const car = [v?.year, v?.make, v?.model].filter(Boolean).join(" ") || "your vehicle";
      return {
        recipient: { name: owner?.name ?? null, phone: owner?.phone ?? null, email: owner?.email ?? null },
        vehicleLabel: v ? [v.year, v.make, v.model].filter(Boolean).join(" ") : "",
        service: d.service, price: d.price ?? null,
        defaultChannel: owner?.email ? ("email" as const) : ("sms" as const),
        sms: { message: buildWinbackMessage(biz.name, d.service, d.price, owner?.name, car) },
        email: buildWinbackEmail(biz.name, d.service, d.price, owner?.name, car),
      };
    }),

  // Send the reviewed win-back STRAIGHT to the declining customer (no Marketer
  // round-trip, we already know exactly who and what).
  sendWinback: protectedProcedure
    .input(z.object({ serviceId: z.number(), channel: z.enum(["email", "sms"]).default("email"), subject: z.string().max(200).optional(), content: z.string().max(4000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const declined = await getDeclinedServicesByBusiness(biz.id);
      const d = declined.find((x) => x.id === input.serviceId);
      if (!d) throw new TRPCError({ code: "NOT_FOUND" });
      const v = await getVehicleById(biz.id, d.vehicleId);
      const customers = await getCustomersByBusinessId(biz.id);
      const owner = v?.customerId ? customers.find((c) => c.id === v.customerId) : undefined;
      const car = [v?.year, v?.make, v?.model].filter(Boolean).join(" ") || "your vehicle";
      const previewed = input.channel === "email"
        ? buildWinbackEmail(biz.name, d.service, d.price, owner?.name, car)
        : { subject: undefined, body: buildWinbackMessage(biz.name, d.service, d.price, owner?.name, car) };
      const body = input.content?.trim() || previewed.body;
      return sendDirect(biz, ctx.user.id, owner, input.channel, { subject: input.subject ?? previewed.subject, body }, `Win-back: ${d.service}, ${car}`);
    }),

  // `content` (optional) lets the owner send the edited text from the preview.
  draftWinback: protectedProcedure
    .input(z.object({ serviceId: z.number(), content: z.string().max(1000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const declined = await getDeclinedServicesByBusiness(biz.id);
      const d = declined.find((x) => x.id === input.serviceId);
      if (!d) throw new TRPCError({ code: "NOT_FOUND" });
      const v = await getVehicleById(biz.id, d.vehicleId);
      const customers = await getCustomersByBusinessId(biz.id);
      const owner = v?.customerId ? customers.find((c) => c.id === v.customerId) : undefined;
      const car = [v?.year, v?.make, v?.model].filter(Boolean).join(" ") || "your vehicle";
      const message = input.content?.trim() || buildWinbackMessage(biz.name, d.service, d.price, owner?.name, car);
      const id = await draftCampaign(biz.id, { name: `Win-back: ${d.service}, ${car}`, channel: "sms", words: message });
      await insertFeedItem({ businessId: biz.id, feedType: "campaign_draft", agentType: "marketer", content: `♻️ Win-back drafted: ${owner?.name ?? "a customer"} declined ${d.service} ${d.performedAt ? `~${Math.round((Date.now() - new Date(d.performedAt).getTime()) / (30 * 86400000))} mo ago` : ""}, review in Marketer.`, metadata: { link: "/marketer" } }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return { campaignId: id, message };
    }),

  // ── AI Digital Vehicle Inspection ───────────────────────────────────────────
  listInspections: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const [insp, vehiclesList] = await Promise.all([getInspectionsByBusinessId(biz.id), getVehiclesByBusinessId(biz.id)]);
    const vById = new Map(vehiclesList.map((v) => [v.id, v] as const));
    return insp.map((i) => ({ ...i, vehicleLabel: (() => { const v = vById.get(i.vehicleId); return v ? [v.year, v.make, v.model].filter(Boolean).join(" ") : ""; })() }));
  }),

  createInspection: protectedProcedure
    .input(z.object({
      vehicleId: z.number(),
      items: z.array(z.object({
        area: z.string().min(1).max(120),
        condition: z.enum(["good", "attention", "urgent"]),
        techNote: z.string().optional(),
        price: z.number().int().optional(),
        photoUrl: z.string().url().optional(),
      })).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      if (!supportsAuto(biz.industry, biz.vertical)) throw new TRPCError({ code: "BAD_REQUEST", message: "Auto tools aren't enabled." });
      const v = await getVehicleById(biz.id, input.vehicleId);
      if (!v || v.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      // AI: turn tech notes into customer-friendly explanations + an overall summary. Asked
      // BEFORE anything is saved: a failed call throws its own error and a reply with no
      // summary says so, so no inspection is created or announced without them (the owner, 10-05).
      const car = [v.year, v.make, v.model].filter(Boolean).join(" ");
      const flagged = input.items.filter((it) => it.condition !== "good");
      const resp = await invokeLLM({ factsOnly: true,
        messages: [
          { role: "system", content: "You explain a car's inspection findings to a NON-technical owner in a calm, honest, non-scary way that builds trust. STRICT JSON only." },
          { role: "user", content: `Vehicle: ${car}. Findings:\n${input.items.map((it) => `- ${it.area} [${it.condition}]${it.techNote ? `: ${it.techNote}` : ""}${it.price ? ` ($${it.price})` : ""}`).join("\n")}\n\nReturn {"summary":"1-2 warm sentences on overall condition and what to prioritize","items":[{"area":"<exact area>","explanation":"1 sentence: what it means + why it matters, plain English"}]}. Only include explanations for items that are 'attention' or 'urgent'.` },
        ],
      });
      const text = String(resp.choices[0]?.message?.content ?? "");
      const obj = extractJsonObject(text) as any;
      const summary = typeof obj?.summary === "string" ? obj.summary.trim() : "";
      if (!summary) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `The inspection was not created: the AI's reply had no summary in it: ${text.slice(0, 300) || "(empty)"}` });
      const explained: any[] = Array.isArray(obj?.items) ? obj.items : [];

      const token = nanoid(24);
      const inspection = await createInspection({ businessId: biz.id, vehicleId: v.id, customerId: v.customerId ?? null, shareToken: token, status: "draft", mileage: v.mileage ?? null, summary } as any);
      for (let i = 0; i < input.items.length; i++) {
        const it = input.items[i];
        // resolver-ok: an explained area in our own vocabulary, not a record
        const match = explained.find((x: any) => String(x?.area ?? "").toLowerCase() === (it.area || "").toLowerCase());
        const explanation = typeof match?.explanation === "string" && match.explanation.trim() ? match.explanation.trim() : undefined;
        await addInspectionItem({ inspectionId: (inspection as any).id, businessId: biz.id, ...it, sortOrder: i, ...(explanation ? { explanation } : {}) } as any);
      }
      // parse-only: URL syntax
      const base = (ENV.appUrl || "https://example.com").replace(/\/$/, "");
      await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "system", content: `🔍 Digital inspection created for ${car}: ${flagged.length} item(s) flagged. Share it with the customer.`, metadata: { link: "/garage" } }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return { inspectionId: (inspection as any).id, shareToken: token, link: `${base}/inspection/${token}` };
    }),

  // PUBLIC, the customer-facing inspection report.
  publicInspection: publicPageProcedure
    .input(z.object({ token: z.string().min(1) }))
    .query(async ({ input }) => {
      const insp = await getInspectionByToken(input.token);
      if (!insp) return null;
      const [biz, v, items] = await Promise.all([getBusinessById(insp.businessId), getVehicleById(insp.businessId, insp.vehicleId), getInspectionItems(insp.businessId, insp.id)]);
      if (insp.status === "draft" || insp.status === "sent") await updateInspection(insp.businessId, insp.id, { status: "viewed" });
      return {
        business: biz ? { name: biz.name, phone: biz.phone, logoUrl: biz.logoUrl } : null,
        vehicle: v ? { label: [v.year, v.make, v.model].filter(Boolean).join(" "), plate: v.plate } : null,
        mileage: insp.mileage, summary: insp.summary, status: insp.status,
        items: items.map((it) => ({ id: it.id, area: it.area, condition: it.condition, explanation: it.explanation, price: it.price, photoUrl: it.photoUrl, decision: it.decision })),
      };
    }),

  // PUBLIC, customer approves/declines a line item.
  decideItem: publicPageProcedure
    .input(z.object({ token: z.string().min(1), itemId: z.number(), decision: z.enum(["approved", "declined"]) }))
    .mutation(async ({ input }) => {
      const insp = await getInspectionByToken(input.token);
      if (!insp) throw new TRPCError({ code: "NOT_FOUND" });
      const item = await getInspectionItemById(insp.businessId, input.itemId);
      if (!item || item.inspectionId !== insp.id) throw new TRPCError({ code: "NOT_FOUND" });
      await updateInspectionItem(insp.businessId, input.itemId, { decision: input.decision });
      // If the customer DECLINED, log it as a declined service → feeds win-back.
      if (input.decision === "declined") {
        await insertVehicleService({ businessId: insp.businessId, vehicleId: insp.vehicleId, service: item.area, status: "declined", mileage: insp.mileage ?? undefined, price: item.price ?? undefined, performedAt: new Date() } as any).catch((e) => backgroundWriteFailed("logging the declined service for win-back", e));
      }
      await insertFeedItem({ businessId: insp.businessId, feedType: "task_update", agentType: "system", content: `🔍 Customer ${input.decision} "${item.area}" on their inspection.`, metadata: { link: "/garage" } }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return { ok: true };
    }),
});
