/**
 * Customers. The CRM every business gets, in the shell.
 *
 * The owner: "we need a CRM for horizontal also, not sure where it went, because
 * previously we had a CRM." It went nowhere. It is the Retention page at /contacts, backed
 * by a full `retention` router, list, add, edit, delete, import, tags, stats, and the
 * shell shipped with four places, none of them customers. Horizontal belongs to every
 * business; a CRM reachable only by typing a URL belongs to nobody.
 *
 * ## What a row says
 *
 * Name, tags, when they were last in, how many times. And the persona the server computes
 * from those, new, regular, occasional, lapsed, lost, as a plain word, only when it is
 * not "regular". A list where every row wears a label is a list where none of them do.
 *
 * ## What the page can change, and what it cannot
 *
 * Add and Import put people IN. The panel edits one: details, a note, a duplicate folded
 * in (`retention.mergeContacts`), removal. Nothing here sends to them: reaching a
 * customer is an outbound act and it is a sentence in the conversation, where every send
 * passes the same gate. The panel's chips are the way there.
 */
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import type { PanelContent } from "./Panel";
import { NotRead } from "./NotRead";
import { namePossessive } from "../../../shared/possessive";
import { notImportedSaid, rowsOf } from "../../../shared/rowCells";
import { cardLine, type RecordShown } from "@/lib/recordWhole";
import { CONTACT_TYPES, type ContactType } from "@shared/contactType";
import type { ContactCard } from "@shared/contactCard";
import { personLinks, personRows } from "./personCard";

type Contact = {
  /** The person whole as the server's display says it (server records/shown.ts): every fact by its label; the panel lists it. */
  shown?: RecordShown | null;
  id: number; name: string; email: string | null; phone: string | null;
  /** What they are to him in plain words, from their typed roles (shared/contactType.ts); null: none of the types. */
  type?: ContactType | null;
  /** True when what each is could not be read just now: said once over the list, never shown as no type. */
  typeNotRead?: boolean;
  /** Where they are, as it was said or typed. */
  address?: string | null;
  tags: unknown; notes: string | null; persona: string | null;
  /** A trade that keeps its own days: "deal closed Sep 18", in place of a group worked out from visits. */
  lastDeal?: string | null;
  /** The day alone ("Sep 18"), for the detail. */
  lastDealOn?: string | null;
  /** False: the trade keeps its own days (or they could not be read), so no visit date or count is shown. */
  visitsApply?: boolean;
  lastVisitDate: string | Date | null; totalVisits: number | null;
  optInEmail: boolean | null; optInSms: boolean | null; createdAt: string | Date;
  /** A plan or membership that has not ended yet. */
  membershipEndsAt?: string | Date | null;
  /** The parts of this row the server could not read just now ("referredBy"). Absent when all was read. */
  notRead?: string[];
  /** The customer who sent them, when they came through a referral. */
  referredBy?: string | null;
  /** Their companies or entities, or the people this entity belongs to, by record id (server/contactEntities.ts, #3527). */
  entities?: unknown;
};


const PERSONAS = ["new", "regular", "occasional", "lapsed", "lost"] as const;
const onPlan = (c: Contact): boolean => !!c.membershipEndsAt && new Date(c.membershipEndsAt as string).getTime() > Date.now();

/**
 * The filters, as chips. The same cuts the chat makes ("who's on a plan", "who came
 * from the referral programme", "my lapsed customers", "who's tagged VIP"), so what a
 * sentence lists and what the page shows are one list.
 */
type Pick = { persona: string | null; tag: string | null; onPlan: boolean; referred: boolean; type: ContactType | null };
const NO_PICK: Pick = { persona: null, tag: null, onPlan: false, referred: false, type: null };

const when = (at: unknown): string => {
  const d = at ? new Date(at as string) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
};
const tagsOf = (t: unknown): string[] => (Array.isArray(t) ? t.map(String) : []);
/** The word beside a name. "regular" is the default and says nothing, so it is not shown. */


export function Customers({ onOpenPanel, onAsk, onOpenDeal }: {
  onOpenPanel: (c: PanelContent | null) => void; onAsk: (s: string) => void;
  /** Opens a deal in the panel in place; the shell provides it. */
  onOpenDeal?: (id: number) => void;
}) {
  const utils = trpc.useUtils();
  const list = trpc.retention.listContacts.useQuery();
  const stats = trpc.retention.stats.useQuery();
  const updateContact = trpc.retention.updateContact.useMutation();
  const deleteContact = trpc.retention.deleteContact.useMutation();
  const mergeContacts = trpc.retention.mergeContacts.useMutation();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<Pick>(NO_PICK);

  const rows = (list.data ?? []) as Contact[];
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((c) => {
      // parse-only: search over stored names; returns candidates, never picks (his own search box)
      if (needle && ![c.name, c.email, c.phone, ...tagsOf(c.tags)].some((v) => v && String(v).toLowerCase().includes(needle))) return false;
      if (pick.persona && (c.persona ?? "regular") !== pick.persona) return false;
      if (pick.tag && !tagsOf(c.tags).some((t) => t.toLowerCase() === pick.tag!.toLowerCase())) return false;
      if (pick.onPlan && !onPlan(c)) return false;
      if (pick.referred && !c.referredBy) return false;
      if (pick.type && c.type !== pick.type) return false;
      return true;
    });
  }, [rows, q, pick]);
  /** The chips worth showing: a persona somebody is in, a tag somebody has, a plan, a referral. */
  const chips = useMemo(() => {
    return {
      personas: PERSONAS.filter((p) => rows.some((c) => (c.persona ?? "regular") === p)),
      anyPlan: rows.some(onPlan),
      anyReferred: rows.some((c) => !!c.referredBy),
      // The types somebody is, in the rule's own order (client first): a type nobody is draws no chip.
      types: CONTACT_TYPES.filter((t) => rows.some((c) => c.type === t)),
    };
  }, [rows]);
  const picked = !!(pick.persona || pick.tag || pick.onPlan || pick.referred || pick.type);

  const refresh = async () => {
    await Promise.all([utils.retention.listContacts.invalidate(), utils.retention.stats.invalidate()]);
  };
  /** After a write the panel re-reads the person from the list, so it shows the row, not the click. */
  const reopen = async (id: number, said: string) => {
    toast.success(said);
    await refresh();
    const fresh = ((await utils.retention.listContacts.fetch()) as Contact[]).find((x) => x.id === id);
    if (fresh) open(fresh); else onOpenPanel(null);
  };

  const open = async (c: Contact) => {
    const others = rows.filter((x) => x.id !== c.id);
    // ONE CARD FOR ANYONE (Stable 1.0 item 1, the owner's check on 36, 10-28): who they are, permission to contact, what they need,
    // deals, tasks, documents, history, as the server built it from his records (server/contactCard.ts); no field's key, no empty
    // section, no chat line. Read on open, so it says what the book says now. Unread, it is said, never shown as an empty card.
    const card = (await utils.retention.contactCard.fetch({ contactId: c.id }).catch(() => null)) as ContactCard | null;
    onOpenPanel({
      about: { type: "contact", id: c.id, label: c.name },
      personCard: true,
      title: c.name,
      subtitle: card?.subtitle || undefined,
      kind: "list",
      rows: card ? [
        ...personRows(card),
        // A trade that keeps its own days says the day their deal closed (the desk and the build lane, 10-15); who referred them.
        ...(c.visitsApply === false && c.lastDealOn ? [{ name: "Deal closed", right: c.lastDealOn }] : []),
        ...(c.referredBy ? [{ name: "Referred by", right: c.referredBy }] : []),
      ] : [{ name: `${namePossessive(c.name)} card could not be read just now`, meta: "Try again in a moment." }],
      controls: [
        {
          kind: "fields", label: "Details",
          fields: [
            { name: "name", placeholder: "Name", value: c.name },
            { name: "email", placeholder: "Email", value: c.email ?? "" },
            { name: "phone", placeholder: "Phone", value: c.phone ?? "" },
            { name: "address", placeholder: "Address", value: c.address ?? "" },
          ],
          submit: "Save",
          onSubmit: async (v) => {
            await updateContact.mutateAsync({
              id: c.id,
              ...(v.name?.trim() ? { name: v.name.trim() } : {}),
              email: (v.email ?? "").trim(),
              phone: (v.phone ?? "").trim(),
              address: (v.address ?? "").trim(),
            });
            await reopen(c.id, "Saved");
          },
        },
        {
          kind: "text", label: "Add a note", placeholder: "What to remember about them", submit: "Add note", multiline: true,
          onSubmit: async (note) => {
            await updateContact.mutateAsync({ id: c.id, notes: [c.notes, note].filter(Boolean).join("\n") });
            await reopen(c.id, "Noted");
          },
        },
        ...(others.length ? [{
          kind: "fields" as const, label: "Merge a duplicate into this one",
          fields: [{ name: "drop", placeholder: "The duplicate entry", options: others.map((o) => ({ value: String(o.id), label: [o.name, o.email ?? o.phone].filter(Boolean).join(" · ") })) }],
          submit: "Merge",
          onSubmit: async (v: Record<string, string>) => {
            if (!v.drop) throw new Error("Pick the duplicate.");
            const dropped = others.find((o) => String(o.id) === v.drop);
            const r = await mergeContacts.mutateAsync({ keepId: c.id, dropId: Number(v.drop) });
            await reopen(c.id, `${dropped?.name ?? "The duplicate"} folded in${r.moved.length ? `: ${r.moved.join(", ")}` : ""}`);
          },
        }] : []),
        {
          kind: "button", label: "Remove", danger: true, confirm: "Off the books. Nothing is sent to them.",
          onClick: async () => {
            await deleteContact.mutateAsync({ id: c.id });
            toast.success(`${c.name} is off the books`);
            await refresh();
            onOpenPanel(null);
          },
        },
      ],
      // A button per deal, opened in this panel by the shell; never a page away.
      links: card ? personLinks(card) : [],
      // What he can ask, chosen by what the card holds (shared/contactCard.ts asksOf): the same on the Clients tab and the phone.
      ask: card ? card.asks : [`Catch me up on ${c.name}`],
      onAsk,
    });
  };

  const s = stats.data as { total?: number; personas?: Record<string, number>; optedInEmail?: number; optedInSms?: number; withEmail?: number; withPhone?: number } | undefined;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-8 py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-medium tracking-tight">Customers</h1>
            <p className="mt-1.5 text-[13px] opacity-50">
              Everyone the business knows. Ask about any of them to reach them.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ImportButton onDone={() => { utils.retention.listContacts.invalidate(); utils.retention.stats.invalidate(); }} />
            <button
              onClick={() => setAdding((v) => !v)}
              className="rounded-lg px-3 py-1.5 text-[13px] font-medium"
              style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}
            >
              {adding ? "Cancel" : "Add"}
            </button>
          </div>
        </div>

        {/* The three numbers. Not a dashboard: no charts, no deltas, no colour. */}
        {s && (
          <div className="mt-5 flex flex-wrap gap-6 text-[13px]">
            <Stat n={s.total ?? 0} word="customers" />
            <Stat n={s.personas?.lapsed ?? 0} word="lapsed" />
            <Stat n={s.personas?.lost ?? 0} word="lost" />
            {/* What is on file, never a permission (Stable 1.0 item 1, 10-28): no permission record exists until consent is built. */}
            <Stat n={s.withEmail ?? 0} word="with an email" />
            <Stat n={s.withPhone ?? 0} word="with a phone" />
          </div>
        )}

        {adding && (
          <AddRow
            onDone={() => { setAdding(false); utils.retention.listContacts.invalidate(); utils.retention.stats.invalidate(); }}
          />
        )}

        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find someone by name, email, phone or tag"
          className="mt-5 w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 text-[14px] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]"
        />

        {/* The "Referred" cut is made from who referred whom: unreadable, it is said, never left out as if nobody was. */}
        {/* parse-only: our own field names in a list of unread fields */}
        {rows.some((c) => (c.notRead ?? []).includes("referredBy")) && (
          <p className="mt-3 text-[12px] opacity-60" role="status">Who referred whom could not be read just now, so the Referred filter is not shown. Try again in a moment.</p>
        )}

        {/* Where each stands in his own records, unreadable: said once, never the visit wording in its place (the desk, 10-15). */}
        {/* parse-only: our own field names in a list of unread fields */}
        {rows.some((c) => (c.notRead ?? []).includes("standing")) && (
          <p className="mt-3 text-[12px] opacity-60" role="status">Your records could not be read just now, so the day each deal closed is not shown. Try again in a moment.</p>
        )}

        {/* The cuts. One chip per cut; a second press clears it. Only chips that would
            show somebody are drawn: an empty filter is a dead button. */}
        {rows.some((c) => c.typeNotRead) && (
          <p className="mt-3 text-[12px] opacity-60" role="status">What each person is could not be read just now, so the types are not shown. Try again in a moment.</p>
        )}

        {/* ONE ROW OF TYPES, EACH ONCE (Stable 1.0 item 1, the desk 10-28: "Past Client" showed as a type and twice as a tag). His tags are
            not filters here: each person's are on their card, under Who. */}
        {rows.length > 0 && chips.types.length ? (
          <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Types">
            {chips.types.map((t) => (
              <Chip key={t} on={pick.type === t} onClick={() => setPick((k) => ({ ...k, type: k.type === t ? null : t }))}>{t}</Chip>
            ))}
          </div>
        ) : null}
        {rows.length > 0 && (chips.personas.length > 1 || chips.anyPlan || chips.anyReferred || picked) ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {chips.personas.length > 1 && chips.personas.map((p) => (
              <Chip key={p} on={pick.persona === p} onClick={() => setPick((k) => ({ ...k, persona: k.persona === p ? null : p }))}>{p}</Chip>
            ))}
            {chips.anyPlan && <Chip on={pick.onPlan} onClick={() => setPick((k) => ({ ...k, onPlan: !k.onPlan }))}>On a plan</Chip>}
            {chips.anyReferred && <Chip on={pick.referred} onClick={() => setPick((k) => ({ ...k, referred: !k.referred }))}>Referred</Chip>}
            {picked && <Chip on={false} onClick={() => setPick(NO_PICK)}>Clear</Chip>}
          </div>
        ) : null}

        {list.isLoading ? (
          <div className="py-12 text-[13px] opacity-40">Reading…</div>
        ) : list.isError ? (
          <NotRead what="Your customers" />
        ) : !rows.length ? (
          <div className="mt-5 rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-6">
            <p className="text-[13px]">Nobody on file yet.</p>
            <p className="mt-1 text-[12px] leading-relaxed opacity-50">
              Add one, import a spreadsheet, or connect a booking and they arrive on their own.
            </p>
          </div>
        ) : !shown.length ? (
          <p className="py-8 text-[13px] opacity-45">{q.trim() ? `Nobody matches "${q}"` : "Nobody in that cut"}{picked && q.trim() ? " with those filters" : ""}.</p>
        ) : (
          <div className="mt-4 flex flex-col">
            {shown.map((c, i) => (
              <button
                key={c.id}
                onClick={() => open(c)}
                className={`flex items-center gap-3 py-3 text-left transition hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px]">
                    {c.name}
                    {c.lastDeal && <>{" "}<span className="ml-1 text-[12px] opacity-50">{c.lastDeal}</span></>}
                  </span>
                  <span className="mt-0.5 block truncate text-[12px] opacity-50">
                    {/* The contact's card, as its contract declares it (the owner's order, 10-20): no fact picked here. */}
                    {cardLine(c.shown) || "No details yet"}
                  </span>
                </span>
                <span className="shrink-0 text-right text-[12px] opacity-50">
                  {c.type ? <span className="block capitalize">{c.type}</span> : null}
                  {c.visitsApply !== false && when(c.lastVisitDate) ? <span className="block">{when(c.lastVisitDate)}</span> : null}
                  {c.visitsApply !== false && c.totalVisits ? <span className="block">{c.totalVisits} {c.totalVisits === 1 ? "visit" : "visits"}</span> : null}
                </span>
                <i className="ti ti-chevron-right text-[16px] opacity-35" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button
    onClick={onClick}
    className={`rounded-full border px-2.5 py-1 text-[12px] capitalize transition ${on ? "border-[var(--shell-line-strong)] bg-[var(--shell-hover)]" : "border-[var(--shell-line)] opacity-70 hover:opacity-100"}`}
  >
    {children}
  </button>
);

const Stat = ({ n, word }: { n: number; word: string }) => (
  <span><span className="text-[18px] font-medium">{n.toLocaleString()}</span> <span className="opacity-50">{word}</span></span>
);

function AddRow({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const add = trpc.retention.addContact.useMutation({
    onSuccess: () => { toast.success(`Added ${name.trim()}`); onDone(); },
    onError: (e) => toast.error(e.message),
  });
  const field = "rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 text-[14px] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]";
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--shell-line)] p-3">
      <input className={`${field} min-w-[160px] flex-1`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" autoFocus />
      <input className={`${field} min-w-[160px] flex-1`} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email, optional" />
      <input className={`${field} min-w-[140px] flex-1`} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone, optional" />
      <button
        disabled={!name.trim() || add.isPending}
        onClick={() => add.mutate({ name: name.trim(), email: email.trim() || undefined, phone: phone.trim() || undefined })}
        className="rounded-lg px-3 py-2 text-[13px] font-medium disabled:opacity-40"
        style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}
      >
        {add.isPending ? "Adding…" : "Add"}
      </button>
    </div>
  );
}

/**
 * A spreadsheet in, people on file. Name, then email and phone if the columns are there;
 * last visit and visits if they are, because those are what make "lapsed" true.
 *
 * Split by the one row splitter (shared/rowCells.ts), quoted commas kept inside their cell. Each row is
 * written through the contact's store on the server, and a row not written is named with why.
 */
export function ImportButton({ onDone }: { onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const imp = trpc.retention.importContacts.useMutation({
    onSuccess: (r) => {
      const { imported, notImported } = r as { imported: number; notImported?: Array<{ row: number; name: string; why: string }> };
      const missed = notImportedSaid(notImported);
      if (missed) toast.warning(`Imported ${imported}. ${missed}`, { duration: 20000 });
      else toast.success(`Imported ${imported}`);
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });
  const take = async (file: File) => {
    const text = await file.text();
    const lines = rowsOf(text);
    if (lines.length < 2) { toast.error("That file has nobody in it under its first line."); return; }
    const head = lines[0].map((h) => h.toLowerCase());
    // parse-only: CSV import column headings, the documented names
    const col = (names: string[]) => head.findIndex((h) => names.includes(h));
    const iName = col(["name", "full name", "customer", "contact"]);
    if (iName < 0) { toast.error("I could not find the names. The first line needs a column called name."); return; }
    const iEmail = col(["email", "e-mail"]), iPhone = col(["phone", "mobile", "cell"]);
    const iLast = col(["last visit", "lastvisit", "last_visit", "last seen"]), iVisits = col(["visits", "total visits", "totalvisits"]);
    const rows = lines.slice(1).map((c) => ({
      name: (c[iName] ?? "").trim(),
      email: iEmail >= 0 ? (c[iEmail] ?? "").trim() || undefined : undefined,
      phone: iPhone >= 0 ? (c[iPhone] ?? "").trim() || undefined : undefined,
      lastVisitDate: iLast >= 0 ? (c[iLast] ?? "").trim() || undefined : undefined,
      // As the file wrote it: the server types it, and names a row whose count is no number.
      totalVisits: iVisits >= 0 ? (c[iVisits] ?? "").trim() || undefined : undefined,
    })).filter((r) => r.name);
    if (!rows.length) { toast.error("Nobody in that file has a name."); return; }
    imp.mutate({ rows });
  };
  return (
    <>
      <input ref={ref} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (ref.current) ref.current.value = ""; if (f) void take(f); }} />
      <button
        onClick={() => ref.current?.click()}
        disabled={imp.isPending}
        className="rounded-lg border border-[var(--shell-line)] px-3 py-1.5 text-[13px] transition hover:bg-[var(--shell-hover)] disabled:opacity-40"
      >
        {imp.isPending ? "Importing…" : "Import"}
      </button>
    </>
  );
}
