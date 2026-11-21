/**
 * A PERSON'S CARD SAYS WHAT, NEVER HOW (Stable 1.0 item 1, the owner's check on 36, 10-28: Mark Hadley opened as raw contact fields,
 * "number as a whole international number", "name as printed", a "Not stated" list of internal fields, "email allowed: yes" beside
 * "Can email: No email on file", and "Now: nothing is running" inside it). A build check ($0, no database, no model): fails with what it
 * found. On the three people he checked (their typed parts from a copy of live, contact details as placeholders; scripts/fixtures):
 * the card (server/contactCard.ts cardOf) names no field's key, has no empty section, no "not stated", no permission said from a
 * default, no em dash, its sections in the order asked; the type rule on cases; the web draws the card with no chat line and no
 * record-whole rows. Not covered: the phone's screen (its own repo, CramMobile) is checked there; the words of his records
 * (a deal's title as he typed it) are shown as stored.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");

const { cardOf } = await import("../server/contactCard");
const { contactTypeOf } = await import("../shared/contactType");
const fixture = JSON.parse(src("scripts/fixtures/card-1028.json")) as { people: Array<Parameters<typeof cardOf>[0]> };
const revive = (p: Parameters<typeof cardOf>[0]) => JSON.parse(JSON.stringify(p), (k, v) => (/At$/.test(k) && typeof v === "string" ? new Date(v) : v)); // parse-only: the fixture's own date keys
const ORDER = ["who", "permission", "requirements", "deals", "tasks", "documents", "history"];
// Every key a contact's or a deal's record holds, as the screens must never print one (camelCase or snake_case, or a word of the old card).
const KEY = /\b[a-z]+[A-Z][A-Za-z]*\b|\b[a-z]+_[a-z_]+\b/;
const OLD_WORDS = /not stated|as a whole international number|name as printed|allowed: yes|can email|can text|nothing is running/i;
for (const raw of fixture.people) {
  const p = revive(raw);
  const card = cardOf(p);
  const keys = card.sections.map((s) => s.key);
  if (keys.join() !== ORDER.filter((k) => keys.includes(k as never)).join()) fails.push(`${p.name}: the sections are out of order: ${keys.join(", ")}`);
  for (const s of card.sections) {
    if (!s.lines.length) fails.push(`${p.name}: the ${s.title} section is empty`);
    for (const l of s.lines) {
      const said = [l.text, l.detail, l.right, l.flag].filter(Boolean).join(" ");
      const words = said.split(/\s+/).filter((w) => !w.includes("@")).join(" "); // an email address is his, not a key
      if (KEY.test(words)) fails.push(`${p.name}: "${said}" names a field's key`);
      if (OLD_WORDS.test(said)) fails.push(`${p.name}: "${said}" is a line of the old card`);
      if (/[\u2013\u2014]/.test(said)) fails.push(`${p.name}: "${said}" has a dash on screen`);
    }
  }
  const perm = card.sections.find((s) => s.key === "permission");
  if (!perm || perm.lines.some((l) => /yes/i.test(l.text))) fails.push(`${p.name}: permission is said from a default`);
}
const [mark, jane, northwind] = fixture.people.map((p) => cardOf(revive(p)));
if (mark.type !== "listing broker" || jane.type !== "client" || northwind.type !== "client") fails.push(`the three are typed ${mark.type}, ${jane.type}, ${northwind.type}; expected listing broker, client, client`);
if (!jane.sections.find((s) => s.key === "who")?.lines.some((l) => l.text.startsWith("Contact for Northwind Dental on "))) fails.push("Jane Doe is not said as Northwind Dental's contact on its deal");
if (mark.sections.some((s) => s.key === "deals" || s.key === "documents")) fails.push("Mark Hadley's card shows a section with nothing in it");

// The type rule on cases.
const deal = (role: string, clientRole: string | null, ended = false) => ({ on: "deal" as const, role, clientRole, ended });
const cases: Array<[Parameters<typeof contactTypeOf>[0], string | null, string | null]> = [
  [[deal("tenant", "tenant")], null, "client"], [[deal("tenant", "tenant", true)], null, "past client"], [[{ on: "search", open: true }], null, "client"],
  [[deal("prospect", "landlord")], null, "prospect"], [[deal("landlord", "tenant")], null, "landlord"], [[{ on: "building" }], null, "landlord"],
  [[deal("co_broker", "tenant")], null, "listing broker"], [[], "broker", "listing broker"], [[], "vendor", "vendor"], [[], null, null], [[{ on: "tenancy" }], null, "tenant"],
];
for (const [roles, kind, want] of cases) if (contactTypeOf(roles, kind) !== want) fails.push(`type of ${JSON.stringify(roles)} / ${kind}: ${contactTypeOf(roles, kind)}, expected ${want}`);

// The web draws the card: no record-whole rows, no "Can email", the person card without the chat's Now line.
const customers = src("client/src/shell/Customers.tsx"), panel = src("client/src/shell/Panel.tsx"), clients = src("client/src/shell/Clients.tsx");
if (customers.indexOf("...wholeRows(c.shown)") >= 0 || customers.indexOf('{ name: "Can email", right: emailReach(c) }') >= 0 || customers.indexOf("...personRows(card),") < 0) fails.push("the Customers panel does not draw the one card");
// 11-05: the chat's part is drawn on This chat only, never over an opened answer (a person's card among them).
if (panel.indexOf("{now && !content?.personCard ?") < 0 && panel.indexOf("{now && !content ?") < 0) fails.push("the chat's Now line is drawn inside a person's card");
if (clients.indexOf("personCard: true, title: card.name") < 0) fails.push("a client on the Clients tab does not open their one card");
if (customers.indexOf("{c.type ? <span className=\"block capitalize\">{c.type}</span> : null}") < 0 || customers.indexOf("chips.types.map((t) =>") < 0) fails.push("the Customers list shows no type, or no filter by it");

// The desk's four changes of 10-28: counts that claim no permission, one row of types, tags on the card, the evaluation's own asks.
if (customers.indexOf('<Stat n={s.withEmail ?? 0} word="with an email" />') < 0 || customers.indexOf('<Stat n={s.withPhone ?? 0} word="with a phone" />') < 0 || /can be emailed|can be texted/.test(customers)) fails.push("the counts still claim a permission: with an email and with a phone are what is on file");
if (customers.indexOf("chips.tags") >= 0 || customers.indexOf('aria-label="Types"') < 0) fails.push("his tags still sit among the type chips");
if (customers.indexOf("ask: card ? card.asks :") < 0 || /last come in|current offer|Who else is like/.test(customers + clients)) fails.push("the old asks are still offered, not the card's");
const want: Record<string, string[]> = {
  "Mark Hadley": ["Catch me up on Mark Hadley"],
  "Jane Doe": ["Catch me up on Jane Doe", "Quick handoff on Jane Doe", "What's holding up Northwind Dental, 915 Lorimer Street Suite 100A?"],
  "Northwind Dental": ["Catch me up on Northwind Dental", "Quick handoff on Northwind Dental", "What's holding up Northwind Dental, 915 Lorimer Street Suite 100A?"],
};
for (const card of [mark, jane, northwind]) if (JSON.stringify(card.asks) !== JSON.stringify(want[card.name])) fails.push(`${card.name}'s asks are ${JSON.stringify(card.asks)}`);
const tagged = cardOf({ ...revive(fixture.people[0]), tags: (await import("../server/contactCard")).tagsOnce(["Past Client", "past client", " VIP ", ""]) });
if (!tagged.sections[0].lines.some((l) => l.text === "Tags: Past Client, VIP")) fails.push("his tags are not on the card under Who, each once");

// A record's name with a dash reads with a comma through the one display rule; a range in running text is not touched.
const { nameWithoutDashes, withoutEmDashes } = await import("../shared/noDashes");
if (nameWithoutDashes("Northwind Dental \u2013 915 Lorimer Street Suite 100A") !== "Northwind Dental, 915 Lorimer Street Suite 100A" || nameWithoutDashes("Acme \u2014 Unit 4") !== "Acme, Unit 4") fails.push("a record's name with a dash is not read with a comma");
if (withoutEmDashes("Open 9:00 AM \u2013 5:00 PM") !== "Open 9:00 AM \u2013 5:00 PM") fails.push("the name rule changed running text (an hours range)");
if (src("server/contactCard.ts").indexOf("text: nameWithoutDashes(l.text)") < 0) fails.push("the card's lines do not go through the name rule");

// The owner's yes 10-28, (b): the deal's name is asked for with a comma, in one sentence of its describe (stored names stay as they are).
if (src("server/verticals/realestate/entities/deal.ts").indexOf("Join the client and the building with a comma, never a dash.") < 0) fails.push("the deal's name is not asked for with a comma, never a dash");

// One place per rule (the desk 10-28): the roles come from the roles view, never a copy of its rule in the card.
const cardSrc = src("server/contactCard.ts");
if (cardSrc.indexOf("SELECT * FROM v_contact_roles WHERE") < 0 || /contact_tie|FOR_COMPANY|forCompanyOf|"ofCompany"/.test(cardSrc)) fails.push("the card works out roles itself, not from answers.v_contact_roles");

if (fails.length) { console.error(`check-card-1028: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-card-1028: the three cards name no field's key and show no empty section, permission is never a default, each type is from typed roles; the web draws the one card");
process.exit(0);
