/**
 * Properties, and Property Management. One component, two places.
 *
 * The owner: "these are my properties, these are my customers, add a property management
 * tab, and property management can have its own documents". Properties lists every
 * building on file; Property Management lists the ones we manage (an AppFolio import, or a
 * tenant added), with the tenants, the rent and the next lease end in the row. A building
 * opens in the panel: its facts, tenants by unit, the vacancies being leased with who is on
 * each (New features 47 and 48), deals on it, and the documents filed under it, with Add a tenant and the sentences that do the rest ("build the move-in
 * packet", "import my AppFolio rent roll").
 *
 * Every write here runs the same function the conversation's door runs (propertyWork.ts),
 * so a tenant added in the panel and one said out loud are the same row.
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import type { PanelContent } from "./Panel";
import { NotRead } from "./NotRead";
import { leaseDaySaid } from "@shared/leaseDaySaid";
import { namePossessive } from "../../../shared/possessive";
import { cardLine, wholeRows, type RecordShown } from "@/lib/recordWhole";

type Row = {
  /** The building whole as the server's display says it; its `card` is the list's summary line. */
  shown?: RecordShown | null;
  id: number; address: string; name: string | null; city: string | null;
  managed: boolean; tenants: number; nextLeaseEnd: string | null; deals: number; documents: number;
  /** Open prospects on this building's vacancies (New feature 47). */
  prospects?: number;
  /** The parts of this row the server could not read just now ("prospects"). Absent when all was read. */
  notRead?: string[];
};
/** A vacancy being leased, with who is on it (New features 47 and 48). Read only here: the work is said in chat. */
type Vacancy = {
  taskId: number; unit: string; label: string;
  prospects: Array<{
    id: number; name: string; company: string | null; stage: string; need: string | null;
    nextStep: string | null; nextStepOn: string | null; lastTouchOn: string; nextShowingAt: string | null;
    hot: boolean; quiet: boolean; due: boolean;
  }>;
};
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const shortTime = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
/** What else is on file for a building he manages (server buildingOnFile.ts): each part only when it is on file. */
export type BuildingOnFile = {
  owner: string | null;
  /** The owner could not be read just now: never the same as no owner on file. */
  ownerNotRead?: true;
  tenants: Array<{ tenancyId: number; owes?: { amount: number; asOf: string; said?: string }; promised?: { amount: number; by: string; said?: string } | null; told?: { kind: "reminder" | "notice" | "plan"; on: string; sent: boolean | null }; leaving?: { noticeOn?: string; moveOutOn?: string; daysNotRead?: true } }>;
  /** `null`: the repairs could not be read just now. */
  repairs: Array<{ taskId: number; issue: string; unit: string | null; emergency: boolean; state: string }> | null;
};

/** What a part of the panel says in its own place when it could not be read: never nothing, never "none". */
export const NOT_READ = "could not be read just now";

/** "2026-10-13" as "Oct 13"; anything else as it came. */
const dayShort = (iso: string) => { const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };
const TOLD: Record<string, string> = { reminder: "reminder", notice: "notice", plan: "payment plan" };

/**
 * What is on file for one tenant beside the lease and the rent, in his words: what they owe, what they promised,
 * the last reminder or notice and whether it has gone, their notice to leave. Nothing for a tenant with none of it. Pure.
 */
export function tenantSaid(t: BuildingOnFile["tenants"][number] | undefined): string[] {
  if (!t) return [];
  return [
    t.owes?.said ? `owes ${t.owes.said}` : "",
    t.promised?.said ? `promised ${t.promised.said}` : t.promised === null ? `a promise to pay ${NOT_READ}` : "",
    // Whether it has gone is on the message's own record: with that not read, neither "sent" nor "waiting" is said.
    t.told ? (t.told.sent === null ? `${TOLD[t.told.kind] ?? t.told.kind} written ${dayShort(t.told.on)}; whether it has gone ${NOT_READ}`
      : t.told.sent ? `${TOLD[t.told.kind] ?? t.told.kind} sent ${dayShort(t.told.on)}` : `${TOLD[t.told.kind] ?? t.told.kind} written ${dayShort(t.told.on)}, waiting for your yes`) : "",
    t.leaving ? [t.leaving.noticeOn ? `gave notice ${dayShort(t.leaving.noticeOn)}` : "has given notice", t.leaving.moveOutOn ? `out ${dayShort(t.leaving.moveOutOn)}` : "", t.leaving.daysNotRead ? `its days ${NOT_READ}` : ""].filter(Boolean).join(", ") : "",
  ].filter(Boolean);
}

/** Where an open repair stands, as it is recorded. Pure. */
export function repairSaid(r: NonNullable<BuildingOnFile["repairs"]>[number]): string {
  return r.state === "open" ? "Open, no vendor sent yet" : r.state === "with a vendor" ? "With a vendor" : "The message to a vendor is waiting for your yes";
}

/** One prospect's line: where they stand, the showing ahead, the next step, the last touch. */
export function prospectLine(p: Vacancy["prospects"][number]): string {
  return [
    p.stage,
    p.nextShowingAt ? `showing ${shortTime(p.nextShowingAt)}` : "",
    p.nextStep ? `next: ${p.nextStep}${p.nextStepOn ? ` (${shortDay(p.nextStepOn)})` : ""}` : "",
    `last touch ${shortDay(p.lastTouchOn)}`,
  ].filter(Boolean).join(" · ");
}

export function Properties({ managedOnly, onOpenPanel, onAsk }: {
  managedOnly: boolean; onOpenPanel: (c: PanelContent | null) => void; onAsk: (s: string) => void;
}) {
  const utils = trpc.useUtils();
  const list = trpc.deals.propertyOverview.useQuery();
  const addTenant = trpc.deals.addTenant.useMutation();
  const setManaged = trpc.deals.setManaged.useMutation();
  const [q, setQ] = useState("");
  const rows = ((list.data ?? []) as Row[]).filter((r) => !managedOnly || r.managed);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    // parse-only: the screen's own search box over stored names; lists, never picks
    return n ? rows.filter((r) => `${r.address} ${r.name ?? ""} ${r.city ?? ""}`.toLowerCase().includes(n)) : rows;
  }, [rows, q]);

  const open = async (r: Row) => {
    onOpenPanel({ title: r.address, subtitle: r.city ?? undefined, kind: "note", body: "Reading the building…", onAsk });
    // His contacts, for who the tenant is (by #id); unreadable, only someone new can be added (said on the field).
    const contacts = await utils.retention.listContacts.fetch().then((rows) => rows as Array<{ id: number; name: string; email?: string | null; phone?: string | null }>, () => null);
    const d = await utils.deals.propertyDetail.fetch({ id: r.id }).catch(() => null) as null | {
      property: { id: number; address: string; city: string | null; managed?: boolean; /** The building whole as the server's display says it (server displayLinks.ts shownOf): every fact by its label. */ shown?: RecordShown | null };
      tenants: Array<{ id: number; tenantName: string; unit: string | null; leaseStartOn: string | null; leaseEndOn: string | null; /** The rent a month, worded from its typed figure ("$4,500/mo"). */ rent: string | null; status: string; source: string }>;
      deals: Array<{ id: number; title: string; kind: string; stage: string }>;
      documents: Array<{ id: number; fileName: string; label: string | null }>;
      leasing?: Vacancy[];
      /** The terms read from each tenant's signed lease, each line with the lease's own words (New feature 72). */
      leaseTerms?: Array<{ tenancyId: number; tenant: string; leaseDocumentId: number | null; lines: string[] }>;
      /** What else is on file for the building: each only when it is on file (server buildingOnFile.ts). */
      onFile?: BuildingOnFile;
      /** The parts of this building the server could not read just now ("leasing", "leaseTerms"). */
      notRead?: string[];
    };
    if (!d) { onOpenPanel({ title: r.address, kind: "note", body: "Could not read that building just now.", onAsk }); return; }
    const current = d.tenants.filter((t) => t.status === "current");
    // A lease still to start: on file, not in place, shown apart (Bug 175). The server says which by date.
    const starting = d.tenants.filter((t) => t.status === "future");
    // parse-only: our own key or enum shown as words, or words back to the key
    const word = (s: string) => s.replace(/_/g, " ");
    const after = async (said: string) => {
      toast.success(said);
      const fresh = (await utils.deals.propertyOverview.fetch().catch(() => null)) as Row[] | null;
      await utils.deals.propertyOverview.invalidate();
      await open(fresh?.find((x) => x.id === r.id) ?? r);
    };
    onOpenPanel({
      about: { type: "building", id: r.id, label: d.property.address },
      title: d.property.address + (d.property.city ? `, ${d.property.city}` : ""),
      subtitle: r.managed ? "managed by you" : undefined,
      kind: "list",
      rows: [
        // The building whole, every fact by its label as the server's display says it (the owner's order, 10-20): no fact picked here.
        ...wholeRows(d.property.shown),
        // Who owns it, and what needs him first: a repair still open, an emergency before the rest.
        ...(d.onFile?.owner ? [{ name: d.onFile.owner, meta: "Owns this building", right: "owner" }] : d.onFile?.ownerNotRead ? [{ name: "The owner", meta: `The owner ${NOT_READ}. Try again in a moment.`, right: "owner" }] : []),
        // Repairs that could not be read say so in their own place: an empty list here would read as none open.
        ...(d.onFile && d.onFile.repairs === null ? [{ name: "Repairs", meta: `Repairs ${NOT_READ}. Try again in a moment.`, right: "repairs" }] : []),
        ...(d.onFile?.repairs ?? []).map((x) => ({ name: `${x.unit ? `${x.unit} · ` : ""}${x.issue}`, meta: repairSaid(x), right: x.emergency ? "emergency repair" : "repair" })),
        ...current.map((t) => ({
          name: `${t.unit ? `${t.unit} · ` : ""}${t.tenantName}`,
          meta: [[t.leaseStartOn ? `from ${leaseDaySaid(t.leaseStartOn)}` : "", t.leaseEndOn ? `to ${leaseDaySaid(t.leaseEndOn)}` : "", t.source === "appfolio" ? "from AppFolio" : ""].filter(Boolean).join(" ") || "lease dates not on file", ...tenantSaid(d.onFile?.tenants.find((x) => x.tenancyId === t.id))].join(" · "),
          right: t.rent ? `rent ${t.rent}` : "rent not on file",
        })),
        ...starting.map((t) => ({
          name: `${t.unit ? `${t.unit} · ` : ""}${t.tenantName}`,
          meta: `not in place yet: ${t.leaseStartOn ? `starts ${leaseDaySaid(t.leaseStartOn)}` : "the lease has not started"}${t.leaseEndOn ? `, to ${leaseDaySaid(t.leaseEndOn)}` : ""}`,
          right: t.rent ? `rent ${t.rent}` : "rent not on file",
        })),
        ...(current.length || starting.length ? [] : [{ name: "No tenants on file", meta: "Add one below, or drop your AppFolio rent roll in the conversation and say \"import it\"." }]),
        // Vacancies being leased, with who is on each: the ones that need him first.
        ...(d.leasing ?? []).flatMap((v) => v.prospects.length
          ? v.prospects.map((p) => ({
              name: `${v.unit ? `${v.unit} · ` : ""}${p.name}${p.company ? ` (${p.company})` : ""}`,
              meta: prospectLine(p),
              right: p.due ? "step due" : p.hot ? "hot" : p.quiet ? "gone quiet" : "prospect",
            }))
          : [{ name: `${v.unit || "Vacancy"} · being leased`, meta: "No open prospect. Say who enquired and I will add them.", right: "vacancy" }]),
        // A part that could not be read says so in its own place: never a building with nobody looking and no terms.
        // parse-only: membership in a typed list of ids, keys or enum values
        ...((d.notRead ?? []).includes("leasing") ? [{ name: `Who is looking at the space ${NOT_READ}`, meta: "Try again in a moment." }] : []),
        // parse-only: membership in a typed list of ids, keys or enum values
        ...((d.notRead ?? []).includes("leaseTerms") ? [{ name: `The lease terms ${NOT_READ}`, meta: "Try again in a moment." }] : []),
        // No lone "lease" tag beside the first term (the test lane, 10-15: it read as a stray word between Start and End); the heading names it.
        ...(d.leaseTerms ?? []).flatMap((l) => l.lines.map((line, i) => ({ name: i === 0 ? `${namePossessive(l.tenant)} lease` : "", meta: line }))),
        ...d.deals.map((x) => ({ name: x.title, meta: `${word(x.kind)} · ${word(x.stage)}`, right: "deal" })),
        // Each file he filed here opens and downloads from its row (the test lane's Flow 4, 10-14).
        ...d.documents.map((x) => ({ name: x.label ?? x.fileName, meta: x.fileName, right: "document", file: { open: `/api/business-file/${x.id}`, download: `/api/business-file/${x.id}?download=1` } })),
      ],
      controls: [
        {
          kind: "fields", label: "Add a tenant",
          fields: [
            // WHO THE TENANT IS, BY THEIR CONTACT'S #ID OR SOMEONE NEW (G3.15): a name one of his contacts has is said back for
            // him to pick, never added unlinked; another person of that name is his own choice here.
            { name: "who", placeholder: contacts ? "Who" : "Your contacts could not be read just now: someone new only", value: "new",
              options: [{ value: "new", label: "Someone new" }, { value: "another", label: "Another person of that name" },
                ...(contacts ?? []).map((c) => ({ value: String(c.id), label: [c.name, c.email ?? c.phone].filter(Boolean).join(" · ") }))] },
            { name: "tenant", placeholder: "Someone new: tenant name" },
            { name: "unit", placeholder: "Unit or suite" },
            { name: "leaseEndOn", placeholder: "Lease ends", type: "date" },
            { name: "rent", placeholder: "Monthly rent", type: "number" },
            { name: "again", placeholder: "New tenant here", value: "",
              options: [{ value: "", label: "New tenant here" }, { value: "another", label: "Another tenant of the same name as one here" }] },
          ],
          submit: "Add",
          onSubmit: async (v) => {
            const picked = v.who && v.who !== "new" && v.who !== "another" ? (contacts ?? []).find((c) => String(c.id) === v.who) : undefined;
            const tenant = picked ? picked.name : v.tenant?.trim();
            if (!tenant) throw new Error("Pick the tenant from your contacts, or type a new tenant's name.");
            // The day and the rent as typed values (g5-rent): the date field gives YYYY-MM-DD, the number field a figure.
            const rentMonthly = v.rent?.trim() ? Number(v.rent) : undefined;
            if (rentMonthly != null && !(Number.isFinite(rentMonthly) && rentMonthly > 0)) throw new Error("The monthly rent, as a figure.");
            await addTenant.mutateAsync({
              propertyId: r.id, tenant, unit: v.unit?.trim() || undefined, leaseEndOn: v.leaseEndOn?.trim() || undefined, rentMonthly,
              ...(picked ? { contactId: picked.id } : v.who === "another" ? { newContact: true } : {}),
              ...(v.again === "another" ? { newTenancy: true } : {}),
            });
            await after(`${tenant} is a tenant at ${r.address}`);
          },
        },
        // A building with tenants is managed by definition; the switch is for the empty ones.
        ...(current.length ? [] : [{
          kind: "select" as const, label: "Property Management", value: r.managed ? "yes" : "no",
          options: [{ value: "yes", label: "We manage it" }, { value: "no", label: "We do not manage it" }],
          onChange: async (v: string) => { await setManaged.mutateAsync({ propertyId: r.id, managed: v === "yes" }); await after(v === "yes" ? "Under Property Management" : "Off Property Management"); },
        }]),
      ],
      ask: [
        ...((d.leasing ?? []).length ? [`Who is hot on ${d.property.address}?`, `Who went quiet at ${d.property.address}?`] : []),
        `What's at ${d.property.address}?`,
        `Build the move-in packet for ${d.property.address} with the lease and the house rules`,
        `Which leases at ${d.property.address} end this year?`,
      ],
      onAsk,
    });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-8 py-8">
        <h1 className="text-[20px] font-medium tracking-tight">{managedOnly ? "Property Management" : "Properties"}</h1>
        <p className="mt-1.5 text-[13px] opacity-75">
          {managedOnly
            ? "The buildings you manage: tenants, rent, lease ends and each building's documents. Drop your AppFolio rent roll in the conversation and say \"import it\" to fill this."
            : "Every building on file. Open one for its tenants, deals and documents."}
        </p>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a building by address, name or city"
          className="mt-5 w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 text-[14px] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]"
        />
        {list.isLoading ? (
          <div className="py-12 text-[13px] opacity-75">Reading the buildings…</div>
        ) : list.isError ? (
          <NotRead what={managedOnly ? "The buildings you manage" : "Your buildings"} />
        ) : !shown.length ? (
          <div className="mt-5 rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-6">
            <p className="text-[13px]">{managedOnly ? "No managed buildings yet." : "No buildings on file yet."}</p>
            <p className="mt-1 text-[12px] leading-relaxed opacity-75">
              {managedOnly
                ? "Say \"add Sam Lee as a tenant at 1400 Harrison, suite 200\", or import your AppFolio rent roll."
                : "A building goes on file when a deal names its address, or when you import your AppFolio rent roll."}
            </p>
          </div>
        ) : (
          <div className="mt-4 flex flex-col">
            {shown.map((r, i) => (
              <button
                key={r.id}
                onClick={() => void open(r)}
                className={`flex items-center gap-3 py-3 text-left transition hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px]">
                    {r.address}
                    {r.managed && !managedOnly ? <span className="ml-2 text-[12px] opacity-75">managed</span> : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[12px] opacity-75">
                    {/* The building's card, as its contract declares it (the owner's order, 10-20): no fact picked here. */}
                    {cardLine(r.shown) || "No details yet"}
                  </span>
                </span>
                <span className="shrink-0 text-right text-[12px] opacity-75">
                  <span className="block">{r.tenants} tenant{r.tenants === 1 ? "" : "s"}{r.deals ? ` · ${r.deals} deal${r.deals === 1 ? "" : "s"}` : ""}{/* parse-only: membership in a typed list of ids, keys or enum values */ (r.notRead ?? []).includes("prospects") ? ` · prospects ${NOT_READ}` : r.prospects ? ` · ${r.prospects} prospect${r.prospects === 1 ? "" : "s"}` : ""}</span>
                  {r.nextLeaseEnd ? <span className="block">next lease ends {leaseDaySaid(r.nextLeaseEnd)}</span> : r.documents ? <span className="block">{r.documents} document{r.documents === 1 ? "" : "s"}</span> : null}
                </span>
                <i className="ti ti-chevron-right text-[16px] opacity-75" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
