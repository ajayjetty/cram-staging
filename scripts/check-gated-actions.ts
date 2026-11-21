/**
 * THE GATED-ACTION POLICY HOLDS, AND ATTACHMENTS BECOME KNOWLEDGE ONLY ON HIS WORD (the owner, 10-23). Fails the build when:
 *  1. a change op of any kind, for a business with no trade or any trade, declares no effect, or waits for his yes by anything but
 *     the one policy (shared/gatedActions.ts waitsForHisYes), or the ops that wait are not exactly the list below (a new hold, or
 *     a hold taken off, is a decision: it is made here, in this list, where the desk sees it);
 *  2. change_record decides a hold any other way than by that function (a tier, a heldWhen, a rule of a kind's own);
 *  3. a capability's band 3 is not the same policy (an outbound send, a paid lookup, or his sentence as the yes);
 *  4. a picture sent with a chat message is anything but that chat's attachment until the knowledge tool keeps it.
 * No database, no network, no model: the registries as the chat builds them and the code's own text.
 *   env -u DATABASE_URL npx tsx scripts/check-gated-actions.ts
 */
import { readFileSync } from "node:fs";

const fails: string[] = [];

async function main(): Promise<void> {
  process.env.DOTENV_CONFIG_PATH = "/dev/null";
  process.env.STRIPE_SECRET_KEY ||= "sk_test_check_never_sent";
  if (process.env.DATABASE_URL) throw new Error("run with DATABASE_URL unset: env -u DATABASE_URL npx tsx scripts/check-gated-actions.ts");
  const { EFFECTS, waitsForHisYes } = await import("../shared/gatedActions");
  const { kindsFor } = await import("../server/records/registry");
  const { allModules } = await import("../server/verticals/registry");
  const { capabilitiesFor } = await import("../server/capabilities/registry");
  const { capabilityEffect } = await import("../server/capabilities/define");
  const { MEDIA_CAME_BY, onlyAChatAttachment } = await import("../server/entities/horizontal/media");

  // ── 1. Every op declares its effect; the ops that wait are exactly these ─────────────────────────────────────────────────
  // Outside: a message to a customer or partner, or a record the public reads or that goes out by itself. "valuesFrom file":
  // a round read from his upload, shown with the file's words first. Every other op is internal and is made at once on his word.
  const WAITING = [
    "ad_plan.remove", "ad_plan.update", "appointment.remind", "deal.show_on_site", "deal.site_rent", "joint_offer.remove", "joint_offer.update", "offer.create", "offer.remove", "offer.update",
    "page.remove", "page.update", "partner.decline", "reviewReply.update", "sequence.update", "sequence_enrolment.update",
    "sequence_step.remove", "sequence_step.update", "social_post.update", "termsRound.from_file", "website.update",
  ];
  const modules: Array<{ id: string } | null> = [null, ...allModules().map((m) => m as unknown as { id: string })];
  const waiting = new Set<string>();
  let ops = 0;
  for (const m of modules) {
    for (const k of kindsFor(m as never)) {
      for (const [op, spec] of Object.entries(k.ops)) {
        ops++;
        const at = `${m?.id ?? "no trade"} ${k.kind}.${op}`;
        if (!(EFFECTS as readonly string[]).includes(spec.effect)) { fails.push(`${at}: declares no effect (internal or outside)`); continue; }
        if ("tier" in spec || "heldWhen" in spec) fails.push(`${at}: still carries a tier or a heldWhen, a second way to decide a hold`);
        if (waitsForHisYes(spec)) waiting.add(`${k.kind}.${op}`);
      }
    }
  }
  const expected = new Set(WAITING);
  const newHolds = Array.from(waiting).filter((x) => !expected.has(x));
  const goneHolds = WAITING.filter((x) => !waiting.has(x));
  if (newHolds.length) fails.push(`ops that now wait for his yes and are not in the list (a new hold is a decision): ${newHolds.join(", ")}`);
  if (goneHolds.length) fails.push(`ops in the list that no longer wait for his yes (a hold taken off is a decision): ${goneHolds.join(", ")}`);
  // The one held for the owner's live test: a booking moved on his word is made at once; the reminder to the customer waits.
  for (const m of modules) {
    const appt = kindsFor(m as never).find((k) => k.kind === "appointment");
    if (!appt) { fails.push(`${m?.id ?? "no trade"}: no appointment kind`); continue; }
    for (const op of ["reschedule", "cancel", "update", "book"]) if (appt.ops[op] && waitsForHisYes(appt.ops[op])) fails.push(`${m?.id ?? "no trade"}: appointment.${op} waits for his yes; a move on his word is made at once`);
    if (!appt.ops.remind || !waitsForHisYes(appt.ops.remind)) fails.push(`${m?.id ?? "no trade"}: appointment.remind does not wait for his yes; it reaches the customer`);
  }

  // ── 2. change_record holds by the one function, and only by it ────────────────────────────────────────────────────────
  const change = readFileSync("server/records/change.ts", "utf8");
  if ((change.match(/waitsForHisYes\(spec\)/g) ?? []).length !== 2) fails.push("server/records/change.ts: the change and the new record no longer each ask waitsForHisYes(spec) before holding"); // parse-only: our own source text
  if (/spec\.tier|heldWhen/.test(change)) fails.push("server/records/change.ts: decides a hold by a tier or a heldWhen again"); // parse-only: our own source text

  // ── 3. A capability waits by the same policy ──────────────────────────────────────────────────────────────────────────
  let caps = 0, band3 = 0;
  for (const m of modules) {
    for (const c of capabilitiesFor(m as never)) {
      caps++;
      const policy = waitsForHisYes({ effect: capabilityEffect(c) }) || !!c.spends || !!c.sentenceIsTheYes;
      if ((c.band.band === 3) !== policy) fails.push(`${m?.id ?? "no trade"} ${c.name}: band ${c.band.band}, but the policy says it ${policy ? "waits" : "does not wait"} for his yes`);
      if (c.band.band === 3 && !m) band3++;
      // A hold read from the records beside the policy (holdNotes.ts holdWhenFor) is a second way to decide one: none is declared.
      if (c.holdsWhen) fails.push(`${m?.id ?? "no trade"} ${c.name}: declares holdsWhen, a hold decided beside the policy`);
    }
  }

  // ── 4. A chat attachment becomes knowledge only by the knowledge tool's keep ─────────────────────────────────────────
  if (!(MEDIA_CAME_BY as readonly string[]).includes("chat")) fails.push("a picture sent with a chat message has no way to be said as one (media.ts MEDIA_CAME_BY has no chat)");
  // Kept as knowledge is keptAt (0178); privateAt says only where its file is, and every photo sent in chat is private from 0178.
  const cases: Array<[string, { uploadedVia: string; privateAt: Date | null; keptAt: Date | null }, boolean]> = [
    ["sent with a message, not kept", { uploadedVia: "chat", privateAt: new Date(), keptAt: null }, true],
    ["sent with a message before 0178, not kept", { uploadedVia: "chat", privateAt: null, keptAt: null }, true],
    ["sent with a message, kept by the knowledge tool (its private original)", { uploadedVia: "chat", privateAt: new Date(), keptAt: new Date() }, false],
    ["put on the Knowledge screen", { uploadedVia: "web", privateAt: new Date(), keptAt: null }, false],
    ["from the phone's library", { uploadedVia: "app", privateAt: new Date(), keptAt: null }, false],
  ];
  for (const [what, m, only] of cases) if (onlyAChatAttachment(m) !== only) fails.push(`a picture ${what}: ${only ? "is" : "is not"} only a chat attachment, but the decision says otherwise`);
  const library = readFileSync("server/routers/library.ts", "utf8");
  if (!/filter\(\(r\) => [^)]*!onlyAChatAttachment\(r\)/.test(library)) fails.push("server/routers/library.ts: the Knowledge shelf shows a picture only sent with a chat message"); // parse-only: our own source text
  if (!/uploadedVia: z\.enum\(\[[^\]]*"chat"/.test(library)) fails.push("server/routers/library.ts: a picture cannot be uploaded as a chat attachment"); // parse-only: our own source text
  const upload = readFileSync("client/src/shell/upload.ts", "utf8");
  if (!/addMedia\.mutateAsync\(\{[^}]*uploadedVia: "chat"/.test(upload)) fails.push("client/src/shell/upload.ts: a picture sent with his words is not sent as a chat attachment"); // parse-only: our own source text
  const routers = readFileSync("server/routers.ts", "utf8");
  if (!/sentPhotos\.has\(a\.id\) && !onlyAChatAttachment\(a\)/.test(routers)) fails.push("server/routers.ts: the line under the answer says a picture only sent with the message is kept in Knowledge"); // parse-only: our own source text
  // A sent picture becomes an entry's photo in one place: keepEntry, the knowledge tool's op keep (a change's new version carries it).
  const { codeGrep } = await import("./codeGrep.mjs");
  const photoWrites = codeGrep("photoOriginalId: Number(", { F: true, dirs: ["server", "shared"] }).split("\n").filter(Boolean);
  if (photoWrites.length !== 1 || !photoWrites[0].startsWith("server/knowledge.ts:")) fails.push(`a picture is made an entry of his knowledge somewhere other than knowledge.ts keepEntry:\n${photoWrites.join("\n")}`);

  if (fails.length) {
    console.error(`gated actions: FAIL (${fails.length})\n  ${fails.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`gated actions: ${ops} change ops on ${modules.length} kinds of business, ${waiting.size} wait for his yes (reach outside, or a file's reading), the rest made at once on his word; ${caps} capabilities by the same policy (${band3} band 3 with no trade); a chat picture is knowledge only once kept. PASS`);
}

main().catch((e) => { console.error(e); process.exit(1); });
