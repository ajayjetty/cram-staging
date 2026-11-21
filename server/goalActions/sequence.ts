/**
 * The sequence goal actions, catalog rows 61 (welcome), 67 (abandoned inquiry), 103
 * (re-engagement). Two actions over the one runner in server/sequences.ts.
 *
 *   create_sequence {kind} , write the ladder's copy and show it. NOTHING is switched on.
 *   enrol_sequence  {kind} , put the people who qualify on it and turn it on.
 *
 * WHY THE SPLIT IS THE APPROVAL. The owner approves a ladder ONCE, by reading its three
 * touches and saying "turn it on", after that every send is that approved copy with a name
 * merged. So `create_sequence` never sets `isActive`, and `enrol_sequence` is the only thing
 * that does. There is no path where copy the owner has not seen reaches a customer.
 *
 * WHO QUALIFIES is derived from real records, never chosen by a model:
 *   welcome       , contacts added in the last 30 days who have never had an appointment.
 *   reengagement  , the lapsed list the radar already computes (`computeWinback`).
 *   quote         , needs a quote to follow up, and this codebase has no quotes model. The
 *                    step says so plainly instead of enrolling a plausible-looking list.
 */
import { backgroundWriteFailed } from "../notRead";
import { invokeLLM } from "../_core/llm";
import { getCustomersByBusinessId, insertActivityLog, insertFeedItem, getDb } from "../db";
import { appointmentRows } from "../appointmentBook";
import { and, eq } from "drizzle-orm";
import { addTurnCard } from "../_core/turnPayload";
import { extractJsonObject } from "../businessContext";
import { computeWinback } from "../routers/retention";
import { EXIT_LABEL, LADDERS, enrolCustomers, enrolmentCounts, findSequence, stepsFor, type Ladder, type LadderKind } from "../sequences";
import { SEQUENCE_STEP_STORE, SEQUENCE_STORE } from "../entities/horizontal/sequence";
import { RefusedWrite } from "../entities/store";
import { inOneTransaction } from "../tenant";
import type { ScheduleCard } from "../../shared/cards";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { forClaude } from "../whichOne";

export type SequenceBiz = { id: number; name: string; industry?: string | null; vertical?: string | null; timezone?: string | null; winbackLapseDays?: number | null; description?: string | null; knowledgeBase?: string | null };

const DAY = 86_400_000;

export function ladderOf(kind: string | undefined): Ladder | null {
  return LADDERS[(kind ?? "").trim().toLowerCase() as LadderKind] ?? null;
}

export type DraftTouch = { stepNumber: number; channel: "email" | "sms"; subject: string; body: string };

function buildPrompt(biz: SequenceBiz, ladder: Ladder): string {
  return [
    `Write the ${ladder.steps.length} messages of a "${ladder.name}" for ${biz.name}${biz.vertical ? ` (a ${biz.vertical})` : ""}.`,
    ``,
    `Each message's job:`,
    ...ladder.steps.map((s, i) => `  ${i + 1}. ${s.channel.toUpperCase()}, ${s.delayDays === 0 ? "sent immediately" : `sent ${s.delayDays} days in`}: ${s.purpose}`),
    ``,
    `RULES, all of them hard:`,
    `- Address the reader as {customer_name}, write that token literally, exactly once, where a first name goes.`,
    `- Never state a price, a discount, a percentage or a date. You do not know any.`,
    `- Never claim a service, award or fact not given below.`,
    `- Short. An email is 60-90 words. An SMS is under 30 words and has no greeting block or sign-off.`,
    `- Plain and human. No "we hope this email finds you well", no exclamation marks, no marketing voice.`,
    `- The last message must say it is the last one.`,
    ...(biz.description ? [``, `About the business: ${biz.description}`] : []),
    ``,
    `Return STRICT JSON only:`,
    `{"touches":[{"stepNumber":1,"subject":"...","body":"..."}]}`,
    `An SMS touch still needs a "subject". Use an empty string.`,
  ].join("\n");
}

async function draftTouches(biz: SequenceBiz, ladder: Ladder): Promise<DraftTouch[]> {
  const resp = await invokeLLM({ factsOnly: true, messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You write short, plain messages for a business. You never invent facts." }, { role: "user", content: buildPrompt(biz, ladder) }] });
  const raw = (resp.choices[0]?.message?.content as string) ?? "";
  const parsed = extractJsonObject(raw) as { touches?: Array<{ stepNumber?: number; subject?: string; body?: string }> } | null;
  if (!parsed?.touches?.length) throw new Error(`the model returned no messages: ${raw.slice(0, 200) || "(empty reply)"}`);
  // Rule 4: a message for a step the ladder does not have has no channel or delay on file: left out, never sent as an email.
  return parsed.touches.flatMap((t, i) => {
    const stepNumber = Number(t.stepNumber) || i + 1;
    const step = ladder.steps[stepNumber - 1];
    return step ? [{ stepNumber, channel: step.channel, subject: String(t.subject ?? "").trim(), body: String(t.body ?? "").trim() }] : [];
  }) as DraftTouch[];
}

/** Pure: the schedule card for a ladder. Exported for tests. */
export function sequenceCard(input: {
  ladder: Ladder;
  touches: DraftTouch[];
  active: boolean;
  counts?: { active: number; byStep: Map<number, number>; completed: number; exited: number };
  enrolled?: number;
  nextRunLabel?: string;
}): ScheduleCard {
  const { ladder, touches, active } = input;
  const steps = ladder.steps.map((s, i) => {
    const n = i + 1;
    const onThis = input.counts?.byStep.get(n) ?? 0;
    // Rule 4: an email's preview is its subject, a text's its words; never one field in the other's place.
    const touch = touches.find((t) => t.stepNumber === n);
    const preview = (touch ? (touch.channel === "email" ? touch.subject : touch.body) : "").slice(0, 60);
    return {
      when: s.delayDays === 0 ? "straight away" : `day ${s.delayDays}`,
      title: preview || s.purpose,
      status: !active ? "waiting for your yes" : onThis ? `${onThis} due` : n === 1 ? "as people join" : "after the one before",
      tone: (!active ? "plain" : onThis ? "good" : "plain") as "plain" | "good",
    };
  });
  const who = input.counts?.active ?? input.enrolled ?? 0;
  return {
    kind: "schedule",
    title: active
      ? `${ladder.name} is on: ${who} ${who === 1 ? "person" : "people"} in it`
      : `${ladder.name}: ${ladder.steps.length} messages, written and waiting on you`,
    subtitle: active
      ? `everyone stops the moment ${EXIT_LABEL[ladder.exit]}${input.counts?.exited ? ` · ${input.counts.exited} already have` : ""}${input.counts?.completed ? ` · ${input.counts.completed} finished the ladder` : ""}`
      : `${ladder.rationale} It stops the moment ${EXIT_LABEL[ladder.exit]}.`,
    steps,
    next: input.nextRunLabel,
    actions: active
      ? [{ label: "Show me the messages", prompt: `Show me the copy of my ${ladder.name.toLowerCase()}.` }]
      : [{ label: `Turn it on and enrol people`, prompt: `Turn on my ${ladder.name.toLowerCase()} and enrol the people who qualify.` }],
    agent: "marketer",
  };
}

/** Write (or rewrite) the ladder's rows. Never sets isActive. */
export async function execCreateSequence(biz: SequenceBiz, userId: number, args: { kind?: string }): Promise<string> {
  const ladder = ladderOf(args?.kind) ?? LADDERS.welcome;
  const db = await getDb();
  if (!db) return "I can't reach the database right now, so I haven't written the sequence.";

  let touches: DraftTouch[];
  try {
    touches = await draftTouches(biz, ladder);
  } catch (err) {
    // Nothing is written: no canned copy stands in for the model. The owner gets the error.
    console.error(`[Sequences] drafting "${ladder.name}" failed for business ${biz.id}:`, err);
    return `I couldn't write the ${ladder.name.toLowerCase()}: ${err instanceof Error ? err.message : String(err)}. Nothing was saved.`;
  }
  // ONE DRAFT, ONE TRANSACTION, THROUGH THE STORES (G3.14c; rule 5): the sequence made once; the touches of an earlier
  // draft marked replaced and kept (never deleted); the new touches written. A refusal anywhere writes none of it.
  const existing = await findSequence(biz.id, ladder.kind);
  try {
    await inOneTransaction(biz.id, async () => {
      let sequenceId: number;
      if (existing) {
        sequenceId = existing.id;
        for (const old of await stepsFor(biz.id, sequenceId)) {
          const gone = await SEQUENCE_STEP_STORE.remove(biz.id, old.id, { op: "redraft" });
          if (!gone.ok) throw new RefusedWrite(gone.refused);
        }
      } else {
        const made = await SEQUENCE_STORE.create(biz.id, { name: ladder.name, triggerType: ladder.kind });
        if (!made.ok) throw new RefusedWrite(made.refused);
        sequenceId = made.id;
      }
      for (const t of touches) {
        const w = await SEQUENCE_STEP_STORE.create(biz.id, {
          sequenceId, stepNumber: t.stepNumber,
          delayDays: ladder.steps[t.stepNumber - 1].delayDays, // Rule 4: every touch is on a step of the ladder (draftTouches)
          channel: t.channel, ...(t.subject ? { subject: t.subject } : {}),
          ...(t.channel === "email" ? { bodyEmail: t.body } : { bodySms: t.body }),
          condition: `exit_if_${ladder.exit}`,
        }, { op: existing ? "redraft" : "create" });
        if (!w.ok) throw new RefusedWrite(w.refused);
      }
    });
  } catch (e) {
    if (e instanceof RefusedWrite) return `I couldn't save the ${ladder.name.toLowerCase()}: ${e.words} Nothing was saved.`;
    throw e;
  }

  const card = sequenceCard({ ladder, touches, active: !!existing?.isActive });
  if (!addTurnCard(card)) {
    await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "marketer", content: card.title, metadata: { kind: "crew_answer", cards: [card] } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({ businessId: biz.id, actorType: "ai", actorId: userId, action: "sequence_drafted", details: `${ladder.name}: ${touches.length} touches drafted (not active)` }).catch((e) => backgroundWriteFailed("the activity log line (sequence_drafted)", e));
  console.log(`[Sequences] drafted "${ladder.name}" for business ${biz.id}: ${touches.length} touches, isActive=false`);

  return [
    `${ladder.name}: ${touches.length} messages, written and waiting on you.`,
    ladder.rationale,
    ``,
    ...touches.map((t) => `${t.stepNumber}. ${ladder.steps[t.stepNumber - 1].delayDays === 0 ? "Straight away" : `Day ${ladder.steps[t.stepNumber - 1].delayDays}`} (${t.channel})${t.subject ? `, "${t.subject}"` : ""}\n${t.body}`),
    ``,
    `Nothing is switched on and nobody is in it yet.`,
    ``,
    forClaude(`enrol_sequence with kind "${ladder.kind}" turns it on and enrols the people who qualify, on his yes.`),
  ].join("\n");
}

/** Pure: who qualifies for a ladder, from real records. Exported for tests. */
export function audienceFor(
  kind: LadderKind,
  input: {
    customers: Array<{ id: number; name: string; createdAt?: Date | string; email?: string | null; phone?: string | null; optInEmail?: boolean; optInSms?: boolean }>;
    everVisited: Set<number>;
    lapsedIds?: number[];
    now?: number;
  },
): Array<{ id: number; name: string; email?: string | null; phone?: string | null; optInEmail?: boolean; optInSms?: boolean }> {
  const now = input.now ?? Date.now();
  if (kind === "welcome") {
    return input.customers.filter((c) => {
      const made = c.createdAt ? new Date(c.createdAt).getTime() : 0;
      return made > now - 30 * DAY && !input.everVisited.has(c.id);
    });
  }
  if (kind === "reengagement") {
    const ids = new Set(input.lapsedIds ?? []);
    return input.customers.filter((c) => ids.has(c.id));
  }
  return []; // quote: needs a quote, and there is no quotes model to read one from
}

export async function execEnrolSequence(biz: SequenceBiz, userId: number, args: { kind?: string }): Promise<string> {
  const ladder = ladderOf(args?.kind) ?? LADDERS.welcome;
  const seq = await findSequence(biz.id, ladder.kind);
  if (!seq) {
    return `There's no ${ladder.name.toLowerCase()} written yet. I'll draft the ${ladder.steps.length} messages first, you read them, then we turn it on.`;
  }
  if (ladder.kind === "quote") {
    return `The quote follow-up is written and ready, but I can't tell who has an open quote. This account has no record of quotes sent. Nobody was enrolled.\n\n${forClaude("the people he names as having an open quote are who it is for; nothing on file says so yet.")}`;
  }

  const [customers, appts] = await Promise.all([
    getCustomersByBusinessId(biz.id),
    appointmentRows(biz.id),
  ]);
  const everVisited = new Set<number>();
  for (const a of appts as Array<{ customerId?: number | null; status: string; startsAt: Date | string }>) {
    if (a.customerId != null && (a.status === "completed" || a.status === "confirmed") && new Date(a.startsAt).getTime() <= Date.now()) everVisited.add(a.customerId);
  }
  let lapsedIds: number[] = [];
  if (ladder.kind === "reengagement") {
    const { candidates } = await computeWinback(biz as never);
    lapsedIds = candidates.map((c) => c.id);
  }
  const audience = audienceFor(ladder.kind, { customers: customers as never, everVisited, lapsedIds });

  if (!seq.isActive) {
    // THE approval: the owner asked for it in their own words, having seen the copy. Through the sequence's store.
    const on = await SEQUENCE_STORE.update(biz.id, seq.id, { isActive: true }, { op: "turn_on" });
    if (!on.ok) return `The ${ladder.name.toLowerCase()} could not be turned on: ${on.refused} Nobody was enrolled.`;
  }
  const result = await enrolCustomers(biz.id, seq.id, ladder, audience as never, biz.timezone);
  const counts = await enrolmentCounts(biz.id, seq.id);
  const steps = await stepsFor(biz.id, seq.id);
  const touches: DraftTouch[] = (steps as Array<{ stepNumber: number; channel: string; subject?: string | null; bodyEmail?: string | null; bodySms?: string | null }>)
    .map((s) => ({ stepNumber: s.stepNumber, channel: (s.channel === "sms" ? "sms" : "email"), subject: s.subject ?? "", body: (s.channel === "sms" ? s.bodySms : s.bodyEmail) ?? "" }));

  const card = sequenceCard({ ladder, touches, active: true, counts, enrolled: result.enrolled, nextRunLabel: result.enrolled ? "the first message goes out on the next tick" : undefined });
  if (!addTurnCard(card)) {
    await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "marketer", content: card.title, metadata: { kind: "crew_answer", cards: [card] } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({ businessId: biz.id, actorType: "ai", actorId: userId, action: "sequence_enrolled", details: `${ladder.name}: ${result.enrolled} enrolled, ${result.alreadyIn} already in, ${result.unreachable} unreachable` }).catch((e) => backgroundWriteFailed("the activity log line (sequence_enrolled)", e));
  console.log(`[Sequences] "${ladder.name}" active for business ${biz.id}, enrolled ${result.enrolled}, already in ${result.alreadyIn}, unreachable ${result.unreachable}`);

  if (!result.enrolled && !counts.active) {
    return ladder.kind === "welcome"
      ? `The ${ladder.name.toLowerCase()} is on, but nobody qualifies right now. It's for contacts added in the last month who haven't been in yet. The next new contact goes on it automatically once you enrol them.`
      : `The ${ladder.name.toLowerCase()} is on, but nobody is lapsed enough to be on it right now. That's a good problem.`;
  }
  return [
    `${ladder.name} is on: ${result.enrolled ? `${result.enrolled} ${result.enrolled === 1 ? "person is" : "people are"} in it` : `${counts.active} already in it`}.`,
    `Everyone stops the moment ${EXIT_LABEL[ladder.exit]}, and nobody gets a fourth message.`,
    result.unreachable ? `${result.unreachable} couldn't be added, no email or phone we're allowed to use.` : "",
    `The messages are the ones you just read. Nothing else gets sent.`,
  ].filter(Boolean).join("\n");
}
