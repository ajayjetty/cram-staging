/**
 * The sequence drain, the half of the runner that touches the world.
 *
 * Every rule that decides ANYTHING lives in server/sequences.ts and is pure (and tested).
 * This module only carries the decisions out: read the signals, ask `decideNextStep`, send
 * the approved copy, record it, advance the enrolment. Runs on the 60-second tick.
 *
 * ⚠️ The copy is the copy the OWNER APPROVED when the sequence was created, stored on
 * `sequenceSteps`, merged per recipient with their first name and nothing else. No model runs
 * at send time, so no touch can say something the owner never read.
 */
import { withBusinessScope } from "./tenant";
import { backgroundWriteFailed } from "./notRead";
import { getBusinessById, getCallLogsByBusinessId, insertContactEvent } from "./db";
import { appointmentRows } from "./appointmentBook";
import { contactsForSending } from "./optOuts";
import { personalizeEmail } from "./sendgrid";
import { sendToContacts } from "./sendDoor";
import { safeZone, hasZone } from "./timezone";
import {
  LADDERS, decideNextStep, dueEnrolments, markEnrolment, sendableAt, sequenceById, stepsFor,
  type CustomerSignals, type Ladder, type LadderKind,
} from "./sequences";

const DAY = 86_400_000;
/** A tick sends at most this many touches, so one big list cannot monopolise the minute. */
const MAX_PER_TICK = 25;

// parse-only: digits of a phone / number
const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/**
 * The observable facts about one customer since a moment, all from records we already keep.
 * Built once per business per tick, not per enrolment.
 */
export async function signalsFor(businessId: number): Promise<Map<number, CustomerSignals>> {
  const [customers, appts, calls] = await Promise.all([
    // Each contact's opt-outs come from this read, so it is not softened: a failed one throws,
    // the tick leaves that enrolment where it is and says so in the log (the desk, 10-10).
    contactsForSending(businessId),
    // NOR ARE THESE TWO (the desk, 10-10). A ladder stops the moment its person books, visits or replies, and
    // those are read from the appointments and the calls. Softened, a failed read came back as no booking and
    // no call: the next touch WENT to someone who had already booked. Nothing stands between this and the
    // send, so a read that fails is thrown: the enrolment stays where it is and the next run reads again.
    appointmentRows(businessId),
    getCallLogsByBusinessId(businessId),
  ]);
  const out = new Map<number, CustomerSignals>();
  const byPhone = new Map<string, number>();
  for (const c of customers as Array<{ id: number; email?: string | null; phone?: string | null; optInEmail?: boolean; optInSms?: boolean }>) {
    out.set(c.id, { email: c.email, phone: c.phone, optInEmail: c.optInEmail, optInSms: c.optInSms });
    const d = digits(c.phone);
    if (d.length >= 7) byPhone.set(d.slice(-10), c.id);
  }
  for (const a of appts as Array<{ customerId?: number | null; status: string; startsAt: Date | string; createdAt: Date | string }>) {
    if (a.customerId == null) continue;
    const s = out.get(a.customerId);
    if (!s) continue;
    // BOOKED is when the appointment was made, a booking is a response to the touch.
    const made = new Date(a.createdAt).getTime();
    if (Number.isFinite(made) && a.status !== "cancelled") s.bookedAtMs = Math.max(s.bookedAtMs ?? 0, made);
    // VISITED is a past appointment they actually attended.
    const at = new Date(a.startsAt).getTime();
    if (a.status === "completed" && Number.isFinite(at)) s.visitedAtMs = Math.max(s.visitedAtMs ?? 0, at);
  }
  // REPLIED: an inbound call from their number. (Inbound SMS and chat replies land as calls or
  // leads today; when a true reply channel exists it joins here and nothing else changes.)
  for (const c of calls as Array<{ callerPhone?: string | null; createdAt: Date | string }>) {
    const id = byPhone.get(digits(c.callerPhone).slice(-10));
    if (id == null) continue;
    const s = out.get(id);
    const t = new Date(c.createdAt).getTime();
    if (s && Number.isFinite(t)) s.repliedAtMs = Math.max(s.repliedAtMs ?? 0, t);
  }
  return out;
}

function ladderFor(triggerType: string): Ladder | null {
  return LADDERS[triggerType as LadderKind] ?? null;
}

/**
 * One pass. Returns how many touches actually went out. A bad row must not take the tick with
 * it; a due list that cannot be read throws (it is never "nothing due").
 */
export async function runDueSequenceSteps(now = new Date()): Promise<number> {
  const due = await dueEnrolments(MAX_PER_TICK, now);
  if (!due.length) return 0;

  const signalCache = new Map<number, Map<number, CustomerSignals>>();
  const seqCache = new Map<number, { row: { id: number; businessId: number; name: string; triggerType: string; isActive: boolean }; steps: Array<{ stepNumber: number; channel: string; subject?: string | null; bodyEmail?: string | null; bodySms?: string | null }> } | null>();
  let sent = 0;

  for (const e of due) await withBusinessScope(e.businessId, async () => {
    try {
      let entry = seqCache.get(e.sequenceId);
      if (entry === undefined) {
        // Through the sequence's store, scoped to the enrolment's business (G3.14c).
        const row = await sequenceById(e.businessId, e.sequenceId);
        entry = row ? { row: row as never, steps: (await stepsFor(e.businessId, e.sequenceId)) as never } : null;
        seqCache.set(e.sequenceId, entry);
      }
      // A sequence the owner has not approved (or has switched off) sends nothing and stays
      // put, approval is the gate, and pausing must not silently drop people's place.
      if (!entry || !entry.row.isActive) return;

      const ladder = ladderFor(entry.row.triggerType);
      if (!ladder) return;

      if (!signalCache.has(e.businessId)) signalCache.set(e.businessId, await signalsFor(e.businessId));
      const signals = signalCache.get(e.businessId)!.get(e.customerId);
      if (!signals) { await markEnrolment(e.businessId, e.id, { status: "exited", exitReason: "no_contact", nextRunAt: null }); return; }

      const biz = await getBusinessById(e.businessId);
      if (!biz) return;
      // No zone on file: the step waits, said on the log, never timed on a default zone (BUILD-1031 rule 4).
      if (!hasZone((biz as { timezone?: string | null }).timezone)) { console.warn(`[sequences] biz=${e.businessId}: no time zone on file; step ${e.id} waits until it is set`); return; }
      const tz = safeZone((biz as { timezone?: string | null }).timezone);
      const enrolledAtMs = new Date(e.enrolledAt).getTime();

      const decision = decideNextStep({
        ladder, stepNumber: e.nextStepNumber, enrolledAtMs,
        // rule4-ok: a step not yet scheduled counts from the enrolment, the ladder's own start (one fact)
        nextRunAtMs: new Date(e.nextRunAt ?? e.enrolledAt).getTime(),
        signals, now: now.getTime(),
      });

      if (decision.do === "wait") return;

      if (decision.do === "exit") {
        await markEnrolment(e.businessId, e.id, { status: "exited", exitReason: decision.reason, nextRunAt: null });
        console.log(`[Sequences] "${entry.row.name}", customer ${e.customerId} exited (${decision.reason}); no further touches`);
        return;
      }

      if (decision.do === "finish") {
        await markEnrolment(e.businessId, e.id, { status: "completed", exitReason: "finished", nextRunAt: null });
        return;
      }

      const advance = async () => {
        const nextNumber = e.nextStepNumber + 1;
        const nextStep = ladder.steps[nextNumber - 1];
        if (!nextStep) {
          await markEnrolment(e.businessId, e.id, { status: "completed", exitReason: "finished", nextRunAt: null, lastSentAt: now });
          return;
        }
        const dueAt = sendableAt(enrolledAtMs + nextStep.delayDays * DAY, nextStep.channel, tz);
        await markEnrolment(e.businessId, e.id, { nextStepNumber: nextNumber, nextRunAt: new Date(dueAt), lastSentAt: now });
      };

      if (decision.do === "skip") {
        console.log(`[Sequences] "${entry.row.name}", customer ${e.customerId} touch ${decision.stepNumber} skipped (${decision.reason})`);
        await advance();
        return;
      }

      // ── send ──
      const step = entry.steps.find((s) => s.stepNumber === decision.stepNumber);
      const customers = await contactsForSending(e.businessId);
      const customer = (customers as Array<{ id: number; name: string; email?: string | null; phone?: string | null }>).find((c) => c.id === e.customerId);
      if (!step || !customer) { await advance(); return; }

      let ok = false;
      const sms = decision.channel === "sms";
      const body = personalizeEmail(((sms ? step.bodySms : step.bodyEmail) ?? "").trim(), customer.name);
      const to = sms ? customer.phone : customer.email;
      if (body && to) {
        // THE ONE SEND DOOR (sendDoor.ts), on his enrolling them: a customer who asked not to be contacted is left out there,
        // read through the contact's store.
        const out = await sendToContacts(biz as never, {
          approval: { by: "enrolled", enrolmentId: e.id }, channel: sms ? "sms" : "email",
          to: [{ to, name: customer.name, contactId: customer.id }],
          compose: { subject: (step.subject ?? entry.row.name).trim(), text: () => body },
        });
        // Who has opted out could not be read: the touch waits (the catch below puts it off), never "nobody has".
        if (out.notRead) throw new Error(out.refused ?? "the opt-outs could not be read");
        const r = out.tries[0];
        // A send that threw is not "not delivered, move on": it goes to the catch below and the touch waits.
        if (r?.threw) throw new Error(r.error ?? "the send threw");
        // Recorded as sent only when it went: now, or before. A try still in flight (claimed by a
        // process that may have died) is not a send to write down (Bug 169's reader).
        ok = !!r && (r.success || (!!r.skipped && !!r.already));
      }

      if (ok) {
        sent++;
        await insertContactEvent({
          businessId: e.businessId, customerId: e.customerId,
          sequenceStepId: (step as { id?: number }).id ?? null, eventType: "sent",
        } as never).catch((err) => backgroundWriteFailed(`the sent record for customer ${e.customerId}`, err));
        console.log(`[Sequences] "${entry.row.name}" touch ${decision.stepNumber}/${ladder.steps.length} → customer ${e.customerId} (${decision.channel})`);
      } else {
        console.warn(`[Sequences] "${entry.row.name}" touch ${decision.stepNumber} could not be delivered to customer ${e.customerId}`);
      }
      await advance();
    } catch (err) {
      console.error(`[Sequences] enrolment #${e.id} failed:`, (err as Error)?.message);
      await markEnrolment(e.businessId, e.id, { nextRunAt: new Date(Date.now() + 6 * 3_600_000) }).catch((err) => backgroundWriteFailed(`putting enrolment #${e.id} off`, err));
    }
  });

  if (sent) {
    console.log(`[Sequences] sent ${sent} touch(es) this tick.`);
  }
  return sent;
}
