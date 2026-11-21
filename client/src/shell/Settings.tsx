/**
 * Settings, inside the shell.
 *
 * The old settings page still exists at /settings and still works. This is not a rewrite
 * of what it DOES: every control here calls exactly the same procedure it always did.
 * What changes is that it stopped being a different product. Clicking Settings used to
 * leave the conversation, load a second sidebar of forty-eight destinations, a red trial
 * banner and a blue button, and land the owner somewhere that looked nothing like where
 * they came from.
 *
 * ## Why it is one column and not tabs
 *
 * Settings is read once at setup and then visited to change ONE thing. Tabs make you
 * guess which of six drawers the thing is in. A single column you can scroll, with the
 * section names down the side, means the answer is always "keep going".
 *
 * ## The save bar only exists when there is something to save
 *
 * A permanently visible Save button teaches people that the page is always half-finished.
 * The bar slides in the moment a field differs from what is stored and goes away when it
 * matches again, so its presence is the answer to "did that take?".
 */
import { BACKUPS_LINE, PRIVACY_PROMISE } from "@shared/knowledge";
import { AssistantsList, ConnectionsList } from "./Connections";
import { useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import { NotRead, notReadSaid } from "./NotRead";
import { onlyChanged } from "./settingsSave";
import { sameValue } from "@shared/sameValue";

type Industry = "dental" | "legal" | "medical" | "realestate" | "restaurant" | "retail" | "other";

const INDUSTRIES: Array<{ value: Industry; label: string }> = [
  { value: "realestate", label: "Real estate" },
  { value: "dental", label: "Dental" },
  { value: "medical", label: "Medical" },
  { value: "legal", label: "Legal" },
  { value: "restaurant", label: "Restaurant" },
  { value: "retail", label: "Retail" },
  { value: "other", label: "Other" },
];

/** Voices Twilio will actually speak. Indian English included, these owners ask for it. */
const VOICES = [
  { value: "Polly.Joanna", label: "Joanna, female, US" },
  { value: "Polly.Matthew", label: "Matthew, male, US" },
  { value: "Polly.Kendra", label: "Kendra, female, US" },
  { value: "Polly.Joey", label: "Joey, male, US" },
  { value: "Polly.Amy", label: "Amy, female, British" },
  { value: "Polly.Brian", label: "Brian, male, British" },
  { value: "Polly.Aditi", label: "Aditi, female, Indian" },
  { value: "Polly.Raveena", label: "Raveena, female, Indian" },
];

const SECTIONS = [
  { id: "business", label: "Business" },
  { id: "hours", label: "Hours" },
  { id: "about", label: "What it knows" },
  { id: "memory", label: "Memory" },
  { id: "brand", label: "Brand" },
  { id: "voice", label: "Writing voice" },
  { id: "email", label: "Email" },
  { id: "google", label: "Google" },
  { id: "connections", label: "Connections" },
  { id: "calls", label: "Calls" },
  { id: "people", label: "People", only: "owner" },
  { id: "team", label: "Team" },
  { id: "repairs", label: "Repairs", only: "realestate" },
  { id: "account", label: "Account" },
  { id: "legal", label: "Privacy and terms" },
] as const;

/** The website's privacy policy and terms of service: their addresses on example.com, and each page's own first line (the phone's Settings says the same). */
const LEGAL_PAGES: Array<[label: string, hint: string, url: string]> = [
  ["Privacy policy", "What Cram keeps, why it keeps it, who helps us run it, and what you can do about it.", "https://example.com/privacy"],
  ["Terms of service", "The agreement between you and Cram when you use the app, on the web or on your phone.", "https://example.com/terms"],
];

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
/** "Monday: 9:00 AM – 5:00 PM" → the day and the rest; anything else is a note (a closure). */
const dayOfLine = (line: string): { day: string; rest: string } | null => {
  const i = line.indexOf(":");
  if (i === -1) return null;
  const day = line.slice(0, i).trim();
  return (DAYS as readonly string[]).includes(day) ? { day, rest: line.slice(i + 1).trim() } : null; // parse-only: a typed day enum
};

/** A team member as the form keeps them; their #id on the team rides along so a save never renumbers them (G3.15). */
type TeamMember = { id?: number; name: string; role: string; phone: string; email: string };

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result);
      resolve(s.slice(s.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Could not read that file"));
    reader.readAsDataURL(file);
  });
}

const EMPTY = {
  name: "",
  industry: "other" as Industry,
  website: "",
  phone: "",
  email: "",
  address: "",
  knowledgeBase: "",
  receptionistName: "",
  receptionistGreeting: "",
  receptionistVoice: "Polly.Joanna",
  humanHandoffPhone: "",
  logoUrl: "",
  brandColorPrimary: "",
  brandColorSecondary: "",
  brandStyleNotes: "",
  brandPhotos: [] as string[],
  /** One entry per day, the part after "Day:"; empty means not on file. */
  hours: DAYS.map(() => "") as string[],
  /** Note lines beside the hours: "Closed Thu, Dec 24, 2026". */
  closures: [] as string[],
  team: [] as TeamMember[],
};
type Form = typeof EMPTY;

/** What the server stores: the seven day lines rebuilt, closures after them, the team trimmed. */
function payloadOf(f: Form) {
  const { hours, closures, team, ...rest } = f;
  const anyHours = hours.some((h) => h.trim());
  const notes = closures.map((c) => c.trim()).filter(Boolean);
  return {
    ...rest,
    ...(anyHours || notes.length
      ? { hours: [...(anyHours ? DAYS.map((d, i) => `${d}: ${hours[i].trim() || "Closed"}`) : []), ...notes] }
      : {}),
    team: team
      .filter((m) => m.name.trim())
      .map((m) => ({ ...(m.id != null ? { id: m.id } : {}), name: m.name.trim(), role: m.role.trim() || undefined, phone: m.phone.trim() || undefined, email: m.email.trim() || undefined })),
  };
}

export function Settings({ onAsk }: { onAsk?: (s: string) => void } = {}) {
  const { logout } = useAuth();
  const utils = trpc.useUtils();
  const business = trpc.business.getMine.useQuery();

  const [form, setForm] = useState<Form>(EMPTY);
  /** What is actually stored, so the save bar can tell whether anything moved. */
  const [stored, setStored] = useState<Form>(EMPTY);
  const hydrated = useRef(false);
  /**
   * WHAT IS STORED HAS BEEN READ INTO THE FORM. Until it has, nothing here may be saved (piece 6 of the sweep of
   * failed reads shown as none; the desk, 10-10): with the load failed the form opened blank, and once a name and
   * an email were typed into it Save sent that blank form over everything else stored: the website, the phone,
   * the address, the notes, the team, and the industry as "other". (A name alone saved nothing: the server refuses
   * an empty email.)
   */
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const b = business.data as Record<string, unknown> | undefined;
    if (!b || hydrated.current) return;
    hydrated.current = true;
    setLoaded(true);
    const next: Form = {
      name: String(b.name ?? ""),
      industry: (b.industry as Industry) ?? "other",
      website: String(b.website ?? ""),
      phone: String(b.phone ?? ""),
      email: String(b.email ?? ""),
      address: String(b.address ?? ""),
      knowledgeBase: String(b.knowledgeBase ?? ""),
      receptionistName: String(b.receptionistName ?? ""),
      receptionistGreeting: String(b.receptionistGreeting ?? ""),
      receptionistVoice: String(b.receptionistVoice ?? "Polly.Joanna"),
      humanHandoffPhone: String(b.humanHandoffPhone ?? ""),
      logoUrl: String(b.logoUrl ?? ""),
      brandColorPrimary: String(b.brandColorPrimary ?? ""),
      brandColorSecondary: String(b.brandColorSecondary ?? ""),
      brandStyleNotes: String(b.brandStyleNotes ?? ""),
      brandPhotos: (b.brandPhotos as string[]) ?? [],
      hours: DAYS.map((d) => {
        const line = (Array.isArray(b.hours) ? (b.hours as unknown[]) : []).map(String).find((l) => dayOfLine(l)?.day === d);
        return line ? dayOfLine(line)!.rest : "";
      }),
      closures: (Array.isArray(b.hours) ? (b.hours as unknown[]) : []).map(String).filter((l) => l.trim() && !dayOfLine(l)),
      team: (Array.isArray(b.team) ? (b.team as Array<Record<string, unknown>>) : []).map((m) => ({
        ...(Number.isInteger(m.id) ? { id: m.id as number } : {}), name: String(m.name ?? ""), role: String(m.role ?? ""), phone: String(m.phone ?? ""), email: String(m.email ?? ""),
      })),
    };
    setForm(next);
    setStored(next);
  }, [business.data]);

  const save = trpc.business.update.useMutation({
    onSuccess: () => {
      utils.business.getMine.invalidate();
      setStored(form);
      toast.success("Saved. Everything it writes from here uses this.");
    },
    onError: (e) => toast.error(e.message),
  });

  // What the website says that the notes do not yet, offered as a list to tick BEFORE anything
  // enters the box, then added under a dated line so it can be found later (09-30: the button
  // used to replace everything typed; then to append five lines nobody could see).
  const [offer, setOffer] = useState<{
    additions: Array<{ fact: string; from: string }>; picked: boolean[]; pagesRead: number; crawledAt: string | null; fromCache: boolean;
  } | null>(null);
  const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const enrich = trpc.business.enrichDescription.useMutation({
    onSuccess: (d) => {
      const pages = d.pagesRead
        ? `Read ${d.pagesRead} page${d.pagesRead === 1 ? "" : "s"} of your website${d.fromCache && d.crawledAt ? ` (kept from ${shortDate(d.crawledAt)})` : ""}.`
        : "";
      if (!d.additions.length) {
        setOffer(null);
        toast.success(`Nothing new: your notes already have what the website says. ${pages}`.trim());
        return;
      }
      setOffer({ additions: d.additions, picked: d.additions.map(() => true), pagesRead: d.pagesRead, crawledAt: d.crawledAt ?? null, fromCache: !!d.fromCache });
    },
    onError: (e) => toast.error(e.message),
  });
  const addPicked = () => {
    if (!offer) return;
    const lines = offer.additions.filter((_, i) => offer.picked[i]).map((a) => a.fact);
    if (!lines.length) { setOffer(null); return; }
    const marker = `From your website, ${shortDate(new Date().toISOString())}:`;
    setForm((f) => {
      const have = f.knowledgeBase.trim();
      return { ...f, knowledgeBase: `${have ? `${have}\n\n` : ""}${marker}\n${lines.join("\n")}` };
    });
    setOffer(null);
    toast.success(`Added ${lines.length} under your notes, marked with today's date. Save when you're ready.`);
  };

  const dirty = useMemo(
    () => !sameValue(form, stored),
    [form, stored],
  );
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setMember = (i: number, patch: Partial<TeamMember>) =>
    set("team", form.team.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  // People who sign in (New feature 83): only a role that may manage them sees the section.
  const me = trpc.people.me.useQuery(undefined, { staleTime: 60_000, retry: false });
  const canManagePeople = !!me.data?.allowed.includes("people.manage"); // parse-only: a typed permission code

  return (
    <div className="relative flex min-h-0 flex-1">
      {/* The section list. Not tabs: it scrolls you there, it does not hide the rest. */}
      <nav className="hidden w-44 shrink-0 flex-col gap-0.5 overflow-y-auto py-8 pl-6 lg:flex">
        {SECTIONS.filter((s) => !("only" in s) || s.only === form.industry || (s.only === "owner" && canManagePeople)).map((s) => (
          <a
            key={s.id}
            href={`#set-${s.id}`}
            className="rounded-lg px-2.5 py-1.5 text-[13px] opacity-55 transition hover:bg-[var(--shell-hover)] hover:opacity-100"
          >
            {s.label}
          </a>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] px-8 py-8 pb-32">
          <h1 className="text-[20px] font-medium tracking-tight">Settings</h1>
          <p className="mt-1.5 text-[13px] leading-relaxed opacity-50">
            What your crew knows and how it sounds. Change anything here and the next thing
            it writes uses it.
          </p>

          {/* A load that failed is said, above a form that is then only blanks, and nothing can be saved from it. */}
          {!loaded && business.isError && (
            <div className="mt-6 rounded-xl border border-[var(--shell-line)] px-4 py-3 text-[13px] leading-relaxed" role="status">
              <p>{notReadSaid("Your business details")}</p>
              <p className="mt-1 text-[12px] opacity-60">The boxes below are empty because nothing was read, not because nothing is stored. Nothing can be saved from here until they are read.</p>
            </div>
          )}

          <Section id="business" title="Business" hint="The facts that end up on every document and in every reply.">
            <Field label="Business name" required>
              <TextInput value={form.name} onChange={(v) => set("name", v)} placeholder="Example Realty" />
            </Field>
            <Field label="Industry" hint="This decides what extra you get on top of everything else.">
              <Picker
                value={form.industry}
                onChange={(v) => set("industry", v as Industry)}
                options={INDUSTRIES}
              />
            </Field>
            <Field label="Website">
              <TextInput value={form.website} onChange={(v) => set("website", v)} placeholder="https://yourbusiness.com" />
            </Field>
            <Field label="Phone" hint="The number your customers already dial.">
              <TextInput value={form.phone} onChange={(v) => set("phone", v)} placeholder="(650) 000-0000" />
            </Field>
            <Field label="Email" hint="Replies to anything sent for you land here.">
              <TextInput value={form.email} onChange={(v) => set("email", v)} placeholder="hello@example.com" />
            </Field>
            <Field label="Address">
              <TextInput value={form.address} onChange={(v) => set("address", v)} placeholder="123 Main St, Redwood City, CA" />
            </Field>
          </Section>

          <Section
            id="hours"
            title="Hours"
            hint='Read on every call and printed on every page. Say it in chat too: "closed Mondays", "we are closed on the 24th".'
          >
            <div className="flex flex-col gap-2">
              {DAYS.map((d, i) => (
                <div key={d} className="flex items-center gap-3">
                  <span className="w-24 shrink-0 text-[13px] opacity-60">{d}</span>
                  <TextInput
                    value={form.hours[i]}
                    onChange={(v) => set("hours", form.hours.map((h, j) => (j === i ? v : h)))}
                    placeholder="9:00 AM – 5:00 PM, or Closed"
                  />
                </div>
              ))}
            </div>
            <Field label="Closed on" hint="Dates the doors are shut. Each one is quoted with the hours.">
              <div className="flex flex-col gap-2">
                {form.closures.map((c, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <TextInput value={c} onChange={(v) => set("closures", form.closures.map((x, j) => (j === i ? v : x)))} placeholder="Closed Thu, Dec 24, 2026" />
                    <Btn kind="quiet" onClick={() => set("closures", form.closures.filter((_, j) => j !== i))}>Remove</Btn>
                  </div>
                ))}
                <div>
                  <Btn kind="quiet" onClick={() => set("closures", [...form.closures, "Closed "])}>Add a closure</Btn>
                </div>
              </div>
            </Field>
          </Section>

          <Section
            id="about"
            title="What it knows"
            hint="Hours, services, how you talk. This is read before anything is written."
          >
            <Area
              rows={7}
              value={form.knowledgeBase}
              onChange={(v) => set("knowledgeBase", v)}
              placeholder="What you do, who you do it for, hours, anything a new hire would need on day one."
            />
            <div className="mt-2.5 flex items-center gap-2">
              <Btn
                kind="quiet"
                disabled={enrich.isPending || !form.website.trim()}
                onClick={() => enrich.mutate({ current: form.knowledgeBase })}
              >
                {enrich.isPending ? "Reading your website…" : "Add what my website says"}
              </Btn>
              {!form.website.trim() && (
                <span className="text-[12px] opacity-45">Add a website above first.</span>
              )}
            </div>
            {offer && (
              <div className="mt-3 rounded-lg border border-[var(--shell-line)] p-3">
                <p className="text-[12.5px] opacity-70">
                  Your website says {offer.additions.length} thing{offer.additions.length === 1 ? "" : "s"} your notes don&apos;t have yet
                  {offer.pagesRead ? ` (read ${offer.pagesRead} page${offer.pagesRead === 1 ? "" : "s"}${offer.fromCache && offer.crawledAt ? `, kept from ${shortDate(offer.crawledAt)}` : ""})` : ""}.
                  {" "}Untick anything wrong, then add.
                </p>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {offer.additions.map((a, i) => (
                    <li key={i}>
                      <label className="flex cursor-pointer items-start gap-2 text-[13px] leading-snug">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={offer.picked[i]}
                          onChange={(e) => setOffer((o) => o && { ...o, picked: o.picked.map((p, j) => (j === i ? e.target.checked : p)) })}
                        />
                        <span>
                          {a.fact}
                          {a.from && (
                            <span className="ml-1.5 text-[11.5px] opacity-45">
                              {(() => { try { return new URL(a.from).pathname; } catch { return a.from; } })()}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex items-center gap-2">
                  <Btn onClick={addPicked} disabled={!offer.picked.some(Boolean)}>
                    Add {offer.picked.filter(Boolean).length} to my notes
                  </Btn>
                  <Btn kind="quiet" onClick={() => setOffer(null)}>Not now</Btn>
                </div>
              </div>
            )}
          </Section>

          <MemorySection />

          <Section
            id="brand"
            title="Brand"
            hint="Set once. Every flyer, poster and page comes out looking like you."
          >
            <LogoField value={form.logoUrl} onChange={(v) => set("logoUrl", v)} />
            <Field label="Colours" hint="Used as the accent on anything designed for you.">
              <div className="flex flex-wrap gap-5">
                {([["brandColorPrimary", "Primary"], ["brandColorSecondary", "Secondary"]] as const).map(
                  ([key, label]) => (
                    <div key={key} className="flex items-center gap-2.5">
                      <input
                        type="color"
                        aria-label={label}
                        value={/^#[0-9a-fA-F]{6}$/.test(form[key]) ? form[key] : "#1a1a1a" /* parse-only: a hex colour */}
                        onChange={(e) => set(key, e.target.value)}
                        className="h-9 w-9 cursor-pointer rounded-lg border border-[var(--shell-line)] bg-transparent p-0.5"
                      />
                      <div>
                        <p className="text-[12px] opacity-55">{label}</p>
                        <input
                          value={form[key]}
                          onChange={(e) => set(key, e.target.value)}
                          placeholder="#1a1a1a"
                          className="mt-0.5 w-24 rounded-md border border-[var(--shell-line)] bg-[var(--shell-input)] px-2 py-1 font-mono text-[12px] outline-none focus:border-[var(--shell-line-strong)]"
                        />
                      </div>
                    </div>
                  ),
                )}
              </div>
            </Field>
            <Field label="Style and vibe" hint="How it should look and feel. Layout and imagery both follow this.">
              <Area
                rows={3}
                value={form.brandStyleNotes}
                onChange={(v) => set("brandStyleNotes", v)}
                placeholder="Plain and confident. Real photos of the buildings, never stock. Short headlines."
              />
            </Field>
            <PhotosField value={form.brandPhotos} onChange={(v) => set("brandPhotos", v)} />
          </Section>

          <VoiceSection />
          <EmailSection />
          <GoogleSection />

          {/* What the app can bring in from what he already has (New feature 84). */}
          <Section id="connections" title="Connections" hint="Bring in what you already have. Each says what it brings and where it stands.">
            <ConnectionsList onAsk={onAsk} />
            <AssistantsList />
          </Section>

          <Section
            id="calls"
            title="Calls"
            hint="What happens when someone rings the number you forward to us."
          >
            <Field label="Name it gives" >
              <TextInput
                value={form.receptionistName}
                onChange={(v) => set("receptionistName", v)}
                placeholder="Maya"
              />
            </Field>
            <Field label="Opening line" hint="Leave blank and it introduces the business plainly.">
              <Area
                rows={2}
                value={form.receptionistGreeting}
                onChange={(v) => set("receptionistGreeting", v)}
                placeholder="Thanks for calling Example Realty, how can I help?"
              />
            </Field>
            <Field label="Voice">
              <Picker
                value={form.receptionistVoice}
                onChange={(v) => set("receptionistVoice", v)}
                options={VOICES}
              />
            </Field>
            <Field label="Put a person on" hint="Where a call goes when the caller asks for a human.">
              <TextInput
                value={form.humanHandoffPhone}
                onChange={(v) => set("humanHandoffPhone", v)}
                placeholder="(650) 000-0000"
              />
            </Field>
          </Section>

          {canManagePeople && <PeopleSection />}

          <Section
            id="team"
            title="Team"
            hint="Who works here, so a task can be theirs and a caller can ask for them by name. Names and roles; nobody gets a login from this. To give someone a login, add them under People."
          >
            <div className="flex flex-col gap-2">
              {form.team.map((m, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1.2fr_1fr_1fr_1.2fr_auto]">
                  <TextInput value={m.name} onChange={(v) => setMember(i, { name: v })} placeholder="Name" />
                  <TextInput value={m.role} onChange={(v) => setMember(i, { role: v })} placeholder="Role" />
                  <TextInput value={m.phone} onChange={(v) => setMember(i, { phone: v })} placeholder="Phone" />
                  <TextInput value={m.email} onChange={(v) => setMember(i, { email: v })} placeholder="Email" />
                  <Btn kind="quiet" onClick={() => set("team", form.team.filter((_, j) => j !== i))}>Remove</Btn>
                </div>
              ))}
              <div>
                <Btn kind="quiet" onClick={() => set("team", [...form.team, { name: "", role: "", phone: "", email: "" }])}>Add someone</Btn>
              </div>
            </div>
          </Section>

          {/* Real estate only: the one figure a repair quote is judged by (New feature 50). */}
          {form.industry === "realestate" && <RepairsSection />}

          <Section id="account" title="Account">
            <div className="flex items-center justify-between rounded-xl border border-[var(--shell-line)] px-4 py-3.5">
              <div>
                <p className="text-[13px]">Signed in</p>
                <p className="mt-0.5 text-[12px] opacity-50">
                  {String((business.data as Record<string, unknown> | undefined)?.name ?? "")}
                </p>
              </div>
              <Btn kind="quiet" onClick={() => void logout()}>Sign out</Btn>
            </div>
          </Section>

          {/* PRIVACY AND TERMS: the website's own pages (example.com/privacy and /terms), each opened in a new tab. */}
          <Section id="legal" title="Privacy and terms" hint="They open on example.com.">
            <div className="overflow-hidden rounded-xl border border-[var(--shell-line)]">
              {LEGAL_PAGES.map(([label, hint, url], i) => (
                <a
                  key={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex items-center justify-between gap-4 px-4 py-3.5 transition hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""}`}
                >
                  <div>
                    <p className="text-[13px]">{label}</p>
                    <p className="mt-0.5 text-[12px] opacity-50">{hint}</p>
                  </div>
                  <span aria-hidden className="text-[15px] opacity-40">›</span>
                </a>
              ))}
            </div>
          </Section>
        </div>
      </div>

      {/* Only here when something moved. Its arrival IS the feedback. */}
      {dirty && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pb-6">
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 shadow-lg">
            <span className="pl-2 text-[13px] opacity-60">Unsaved changes</span>
            <Btn kind="quiet" onClick={() => setForm(stored)}>Undo</Btn>
            <Btn
              // Only the boxes he changed (settingsSave.ts): the server leaves alone any field that is not sent. The
              // email rides on every save, as it always has, so the server's check that one is kept still runs.
              onClick={() => save.mutate(onlyChanged(payloadOf(form), form, stored, { boxesOf: { hours: ["hours", "closures"] }, always: ["email"] }) as never)}
              // Never before what is stored was read into the form: a save would put blanks over it.
              disabled={save.isPending || !form.name.trim() || !loaded}
            >
              {save.isPending ? "Saving…" : "Save"}
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── people ─────────────────────────────────────────────────────────── */

/**
 * People who sign in to this account (New feature 83). The owner adds a person by name and
 * email; the sign-up link appears here to copy and send yourself (the app sends nothing). It
 * works once, for 7 days. Remove ends that person's sign-in at once; what they did stays, and
 * their open deals and client searches come back to you.
 */
function PeopleSection() {
  const utils = trpc.useUtils();
  const list = trpc.people.list.useQuery(undefined, { retry: false });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [made, setMade] = useState<{ link: string; name: string; expiresAt: string } | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const add = trpc.people.add.useMutation({
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.why); return; }
      setMade({ link: r.link, name: r.name, expiresAt: r.expiresAt });
      setName(""); setEmail("");
      void utils.people.list.invalidate();
    },
    onError: (e) => toast.error(e.message || "That did not go through. Try again."),
  });
  const cancel = trpc.people.cancelLink.useMutation({ onSuccess: () => void utils.people.list.invalidate() });
  const remove = trpc.people.remove.useMutation({
    onSuccess: (r) => {
      setRemoving(null);
      if (!r.ok) { toast.error(r.why); return; }
      toast.success(`${r.name} can no longer sign in.${r.moved ? ` Their open deals and client searches (${r.moved}) are yours now.` : ""}`);
      void utils.people.list.invalidate();
      void utils.people.names.invalidate();
    },
    onError: (e) => toast.error(e.message || "That did not go through. Try again."),
  });
  const copy = async (link: string) => {
    try { await navigator.clipboard.writeText(link); toast.success("Copied. Send it to them yourself."); }
    catch { toast.error("Could not copy. Select the link and copy it."); }
  };
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "never");

  return (
    <Section
      id="people"
      title="People"
      hint="Everyone here signs in with their own email and password and works in this same account: the same clients, deals, files and memory. Each person's chats are their own."
    >
      {list.isLoading ? (
        <p className="text-[13px] opacity-50">Reading…</p>
      ) : list.isError ? (
        <p className="text-[13px] opacity-60">Could not read the people on this account just now.</p>
      ) : (
        <div className="flex flex-col">
          {(list.data?.people ?? []).map((p, i) => (
            <div key={p.userId} className={`flex flex-wrap items-center justify-between gap-3 py-3 ${i ? "border-t border-[var(--shell-line)]" : ""}`}>
              <div className="min-w-0">
                <p className="truncate text-[13.5px]">{p.you ? `${p.name} (you)` : p.name} <span className="ml-1 text-[12px] opacity-45">{p.roleLabel}</span></p>
                <p className="truncate text-[12px] opacity-50">{p.email} · last signed in {day(p.lastSignedIn)}</p>
              </div>
              {!p.holder && p.id != null && (
                removing === p.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] opacity-60">Their sign-in stops at once. What they did stays.</span>
                    <Btn disabled={remove.isPending} onClick={() => remove.mutate({ memberId: p.id! })}>{remove.isPending ? "…" : "Remove"}</Btn>
                    <Btn kind="quiet" onClick={() => setRemoving(null)}>Keep</Btn>
                  </div>
                ) : (
                  <Btn kind="quiet" onClick={() => setRemoving(p.id)}>Remove</Btn>
                )
              )}
            </div>
          ))}
          {(list.data?.links ?? []).map((l) => (
            <div key={`link-${l.id}`} className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--shell-line)] py-3">
              <div className="min-w-0">
                <p className="truncate text-[13.5px]">{l.name} <span className="ml-1 text-[12px] opacity-45">Link not used yet</span></p>
                <p className="truncate text-[12px] opacity-50">{l.email} · works until {day(l.expiresAt)}</p>
              </div>
              <Btn kind="quiet" disabled={cancel.isPending} onClick={() => cancel.mutate({ linkId: l.id })}>Stop the link</Btn>
            </div>
          ))}
        </div>
      )}

      {made && (
        <div className="rounded-xl border border-[var(--shell-line-strong)] px-4 py-3.5">
          <p className="text-[13px]">The sign-up link for {made.name}. Send it to them yourself. It works once, until {day(made.expiresAt)}.</p>
          <div className="mt-2 flex items-center gap-2">
            <input readOnly value={made.link} onFocus={(e) => e.currentTarget.select()} className={inputClass} />
            <Btn onClick={() => void copy(made.link)}>Copy</Btn>
          </div>
          <p className="mt-1.5 text-[12px] opacity-50">It is shown once. If it is lost, add them again and the old link stops working.</p>
        </div>
      )}

      <Field label="Add a person" hint="Their name and the email they will sign in with.">
        <div className="grid gap-2 sm:grid-cols-[1fr_1.3fr_auto]">
          <TextInput value={name} onChange={setName} placeholder="Name" />
          <TextInput value={email} onChange={setEmail} placeholder="Email" />
          <Btn disabled={add.isPending || !name.trim() || !email.trim()} onClick={() => add.mutate({ name, email })}>
            {add.isPending ? "Adding…" : "Add"}
          </Btn>
        </div>
      </Field>
    </Section>
  );
}

/* ── repairs ─────────────────────────────────────────────────────────── */

/**
 * The repair approval limit (New feature 50): a vendor's quote over this figure waits for the
 * owner's yes. Empty is the standard, or no limit when there is none (every quote waits). Saved by itself: it is not one of the business's own
 * fields, so it does not ride on the page's Save bar.
 */
function RepairsSection() {
  const limit = trpc.deals.repairLimit.useQuery();
  const [text, setText] = useState<string | null>(null);
  const save = trpc.deals.setRepairLimit.useMutation({
    onSuccess: () => { setText(null); void limit.refetch(); toast.success("Saved"); },
    onError: (e) => toast.error(e.message || "That did not save. Try again."),
  });
  const own = limit.data?.own ?? null;
  // No figure made up (#3675): with no standard on the server, empty means no limit, and every quote waits.
  const standard = limit.data?.standard ?? null;
  const shown = text ?? (own == null ? "" : String(own));
  const typed = shown.trim().replace(/[$,\s]/g, ""); // parse-only: a number's commas and dollar sign
  const amount = typed === "" ? null : Number(typed);
  const readable = amount === null || (Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000);
  const changed = text !== null && amount !== own;
  const money = (n: number) => `$${n.toLocaleString("en-US")}`;

  return (
    <Section
      id="repairs"
      title="Repairs"
      hint="A vendor's quote over this amount waits for your yes before anything goes ahead. A quote under it is approved as it is recorded."
    >
      <Field label="Ask me before a repair over" hint={standard == null ? "Leave it empty and every quote waits for you. Set an amount and a quote under it goes ahead." : `Leave it empty to use the standard, ${money(standard)}. 0 means every quote waits for you.`}>
        <div className="flex max-w-[320px] items-center gap-2">
          <TextInput value={shown} onChange={setText} placeholder={standard == null ? "No limit" : money(standard)} />
          <Btn
            disabled={!changed || !readable || save.isPending || limit.isLoading || limit.isError}
            onClick={() => save.mutate({ amount })}
          >
            {save.isPending ? "Saving…" : "Save"}
          </Btn>
        </div>
      </Field>
      {!readable && <p className="mt-2 text-[12px] text-[var(--shell-danger,#b42318)]">Type an amount from 0 to 1,000,000.</p>}
      <p className="mt-2 text-[12px] leading-relaxed opacity-50">
        {/* The amount in force could not be read: said, never "the standard" as if none were set. */}
        {limit.isError ? "The amount in force now could not be read just now." : own == null ? (standard == null ? "Now: no limit set, so every quote waits for your yes." : `Now: the standard, ${money(standard)}.`) : `Now: ${money(own)}.`} It applies to quotes recorded from now on. You can also say it: "ask me before any repair over $2,000".
      </p>
    </Section>
  );
}

/* ── memory ─────────────────────────────────────────────────────────────────── */

/**
 * The things the owner has told it, which every document checks before it writes.
 * Anything said in the conversation lands here on its own, so this screen is mostly
 * somewhere to CORRECT a thing that stopped being true.
 */
function MemorySection() {
  const utils = trpc.useUtils();
  const notes = trpc.notes.list.useQuery();
  const [draft, setDraft] = useState("");
  const [about, setAbout] = useState("");

  const done = () => utils.notes.list.invalidate();
  const add = trpc.notes.add.useMutation({
    onSuccess: (r) => {
      done();
      setDraft("");
      setAbout("");
      toast.success(r.added ? "Noted" : "Already remembered");
    },
    onError: (e) => toast.error(e.message),
  });
  // Forget erases for good, as the Knowledge screen's delete does (the owner's decision, 10-22): asked once, then gone.
  const [confirming, setConfirming] = useState<number | null>(null);
  const forget = trpc.notes.forget.useMutation({
    onSuccess: (r) => { setConfirming(null); done(); toast.success(`Deleted for good.${r.alreadyOut?.length ? ` Already out before you deleted it: ${r.alreadyOut.map((x) => `${x.what} on ${x.when}`).join("; ")}.` : ""}`); },
    onError: (e) => toast.error(e.message),
  });

  const rows = (notes.data ?? []) as Array<Record<string, unknown>>;

  return (
    <Section
      id="memory"
      title={`Memory${rows.length ? ` · ${rows.length}` : ""}`}
      hint={`What it has been told. Anything you say in the conversation shows up here. ${PRIVACY_PROMISE} ${BACKUPS_LINE}`}
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <TextInput
          value={draft}
          onChange={setDraft}
          placeholder="Our regulars prefer a text over an email"
        />
        <div className="sm:w-48 shrink-0">
          <TextInput value={about} onChange={setAbout} placeholder="About what? optional" />
        </div>
        <Btn
          disabled={draft.trim().length < 3 || add.isPending}
          onClick={() =>
            add.mutate({
              body: draft.trim(),
              subjectType: about.trim() ? "property" : "business",
              subjectLabel: about.trim() || null,
            })
          }
        >
          Remember
        </Btn>
      </div>

      {notes.isLoading ? (
        <p className="mt-4 text-[13px] opacity-40">Reading…</p>
      ) : notes.isError && !rows.length ? (
        <NotRead what="What it remembers" />
      ) : !rows.length ? (
        <p className="mt-4 text-[13px] opacity-45">
          Nothing remembered yet. Tell it something in the conversation and it appears here.
        </p>
      ) : (
        <div className="mt-4 flex flex-col">
          {rows.map((n, i) => (
            <div
              key={String(n.id ?? i)}
              className={`group flex items-start gap-3 py-2.5 ${i ? "border-t border-[var(--shell-line)]" : ""}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] leading-relaxed">{String(n.body ?? "")}</span>
                {n.subjectLabel ? (
                  <span className="mt-0.5 block text-[12px] opacity-45">{String(n.subjectLabel)}</span>
                ) : null}
              </span>
              {confirming === Number(n.id) ? (
                <span className="flex shrink-0 items-center gap-2 text-[12px]">
                  <span className="opacity-70">Delete for good? Its words are erased everywhere, the chat too.</span>
                  <button disabled={forget.isPending} onClick={() => forget.mutate({ id: Number(n.id) })} className="rounded-lg px-2.5 py-1 font-medium text-white disabled:opacity-40" style={{ background: "#b42318" }}>Delete</button>
                  <button onClick={() => setConfirming(null)} className="rounded-lg border border-[var(--shell-line-strong)] px-2.5 py-1">Keep it</button>
                </span>
              ) : (
                <button
                  onClick={() => setConfirming(Number(n.id))}
                  className="shrink-0 text-[12px] opacity-0 transition hover:underline group-hover:opacity-50"
                >
                  Forget
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

/* ── writing voice ──────────────────────────────────────────────────────────── */

function VoiceSection() {
  const utils = trpc.useUtils();
  const profile = trpc.voice.get.useQuery();
  const regenerate = trpc.voice.regenerate.useMutation({
    onSuccess: () => { utils.voice.get.invalidate(); toast.success("Built from your own material"); },
    onError: (e) => toast.error(e.message),
  });
  const update = trpc.voice.update.useMutation({
    onSuccess: () => { utils.voice.get.invalidate(); toast.success("Voice saved"); },
    onError: (e) => toast.error(e.message),
  });

  type Draft = { tone: string; phrasesUse: string; phrasesAvoid: string; audience: string; forbiddenClaims: string; signoff: string };
  const [draft, setDraft] = useState<Draft | null>(null);
  const p = profile.data;
  const split = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

  return (
    <Section
      id="voice"
      title="Writing voice"
      hint="How the business sounds. Every email, text and post is written in it, and it learns from each draft you edit before approving."
    >
      {profile.isLoading ? (
        <p className="text-[13px] opacity-40">Reading…</p>
      ) : profile.isError && !p ? (
        // Not "No voice yet" with a button to build one: a voice may be stored, and building would replace it.
        <NotRead what="Your writing voice" />
      ) : !p ? (
        <div className="rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-6">
          <p className="text-[13px]">No voice yet.</p>
          <p className="mt-1 text-[12px] leading-relaxed opacity-50">
            It can build one from your website, your notes and the copy you have already approved.
          </p>
          <div className="mt-3">
            <Btn onClick={() => regenerate.mutate()} disabled={regenerate.isPending}>
              {regenerate.isPending ? "Reading your material…" : "Build it"}
            </Btn>
          </div>
        </div>
      ) : draft ? (
        <div className="flex flex-col gap-3">
          {([
            ["Tone, up to five, comma separated", "tone"],
            ["Phrases that sound like you", "phrasesUse"],
            ["Phrases to avoid", "phrasesAvoid"],
            ["Who you are talking to", "audience"],
            ["Never claim", "forbiddenClaims"],
            ["Sign off", "signoff"],
          ] as const).map(([label, key]) => (
            <Field key={key} label={label}>
              <TextInput value={draft[key]} onChange={(v) => setDraft({ ...draft, [key]: v })} />
            </Field>
          ))}
          <div className="flex gap-2">
            <Btn
              disabled={update.isPending}
              onClick={() => {
                update.mutate({
                  tone: split(draft.tone),
                  phrasesUse: split(draft.phrasesUse),
                  phrasesAvoid: split(draft.phrasesAvoid),
                  audience: draft.audience.trim(),
                  forbiddenClaims: split(draft.forbiddenClaims),
                  signoff: draft.signoff.trim(),
                });
                setDraft(null);
              }}
            >
              {update.isPending ? "Saving…" : "Save voice"}
            </Btn>
            <Btn kind="quiet" onClick={() => setDraft(null)}>Cancel</Btn>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--shell-line)] p-4">
          <div className="flex flex-wrap gap-1.5">
            {p.tone.map((t) => (
              <span
                key={t}
                className="rounded-full px-2.5 py-0.5 text-[12px]"
                style={{ background: "var(--shell-active)" }}
              >
                {t}
              </span>
            ))}
          </div>
          <dl className="mt-3 flex flex-col gap-1.5">
            {p.audience ? <Line k="Talking to" v={p.audience} /> : null}
            {p.phrasesUse.length ? <Line k="Sounds like you" v={p.phrasesUse.join(" · ")} /> : null}
            {p.phrasesAvoid.length ? <Line k="Never sounds like you" v={p.phrasesAvoid.join(" · ")} /> : null}
            {p.forbiddenClaims.length ? <Line k="Never claim" v={p.forbiddenClaims.join(" · ")} /> : null}
            {p.signoff ? <Line k="Sign off" v={p.signoff} /> : null}
          </dl>

          {p.lessons.length > 0 && (
            <div className="mt-4 border-t border-[var(--shell-line)] pt-3">
              <p className="text-[11px] font-medium uppercase tracking-wide opacity-45">
                Learned from your edits
              </p>
              <div className="mt-1.5 flex flex-col gap-1">
                {p.lessons.map((l, i) => (
                  <div key={i} className="group flex items-start justify-between gap-2">
                    <span className="text-[13px] leading-relaxed opacity-75">{l}</span>
                    <button
                      onClick={() => update.mutate({ lessons: p.lessons.filter((_, j) => j !== i) })}
                      className="shrink-0 text-[12px] opacity-0 transition hover:underline group-hover:opacity-50"
                    >
                      Forget
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 flex gap-2">
            <Btn
              kind="quiet"
              onClick={() =>
                setDraft({
                  tone: p.tone.join(", "),
                  phrasesUse: p.phrasesUse.join(", "),
                  phrasesAvoid: p.phrasesAvoid.join(", "),
                  audience: p.audience,
                  forbiddenClaims: p.forbiddenClaims.join(", "),
                  signoff: p.signoff,
                })
              }
            >
              Edit
            </Btn>
            <Btn kind="quiet" onClick={() => regenerate.mutate()} disabled={regenerate.isPending}>
              {regenerate.isPending ? "Rebuilding…" : "Rebuild from my material"}
            </Btn>
          </div>
        </div>
      )}
    </Section>
  );
}

const Line = ({ k, v }: { k: string; v: string }) => (
  <div className="flex gap-2 text-[13px]">
    <dt className="shrink-0 opacity-45">{k}</dt>
    <dd className="opacity-80">{v}</dd>
  </div>
);

/* ── sending domain ─────────────────────────────────────────────────────────── */

function EmailSection() {
  const utils = trpc.useUtils();
  const domain = trpc.sending.get.useQuery();
  const add = trpc.sending.add.useMutation({
    onSuccess: () => { utils.sending.get.invalidate(); toast.success("Added. Now put the records below at your domain."); },
    onError: (e) => toast.error(e.message),
  });
  const check = trpc.sending.check.useMutation({
    onSuccess: (d) => {
      utils.sending.get.invalidate();
      if (d?.status === "verified") toast.success("Verified. Mail now leaves as you.");
      else toast("Not live yet. DNS can take up to an hour.");
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = trpc.sending.remove.useMutation({
    onSuccess: () => { utils.sending.get.invalidate(); toast.success("Removed"); },
  });

  const [host, setHost] = useState("");
  const [from, setFrom] = useState("");
  const d = domain.data;
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => toast.success("Copied"), () => {});

  return (
    <Section
      id="email"
      title="Email"
      hint="Mail sent for you should arrive from you. Verify your domain once and every campaign, follow up and document goes out from your own address."
    >
      {domain.isLoading ? (
        <p className="text-[13px] opacity-40">Reading…</p>
      ) : domain.isError && !d ? (
        // Not the form to add a domain: one may already be set.
        <NotRead what="Your sending domain" />
      ) : !d ? (
        <div className="flex flex-col gap-3">
          <Field label="Your domain">
            <TextInput value={host} onChange={setHost} placeholder="yourbusiness.com" />
          </Field>
          <Field label="Send from">
            <TextInput value={from} onChange={setFrom} placeholder="hello@example.com" />
          </Field>
          <div>
            <Btn
              disabled={add.isPending || !host.trim() || !from.trim()}
              onClick={() => add.mutate({ domain: host.trim(), fromEmail: from.trim() })}
            >
              {add.isPending ? "Setting up…" : "Add my domain"}
            </Btn>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--shell-line)] p-4">
          <div className="flex items-center gap-2.5">
            <span className="text-[14px] font-medium">{d.domain}</span>
            <Status status={String(d.status)} />
          </div>
          {d.fromEmail ? (
            <p className="mt-1.5 text-[13px] opacity-60">
              Sending as {d.fromName ? `${d.fromName} <${d.fromEmail}>` : d.fromEmail}
            </p>
          ) : null}

          {d.status !== "verified" && d.records.length > 0 && (
            <>
              <p className="mt-3 text-[13px] leading-relaxed opacity-60">
                Add these where your domain lives. We check every fifteen minutes and tell
                you the moment it is live.
              </p>
              <div className="mt-2.5 flex flex-col gap-2">
                {d.records.map((r: Record<string, unknown>, i: number) => (
                  <div
                    key={i}
                    className="rounded-lg border border-[var(--shell-line)] p-3 font-mono text-[12px]"
                    style={{ background: "var(--shell-hover)" }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="opacity-50">{String(r.type)}</span>
                      <button
                        onClick={() => copy(String(r.value ?? ""))}
                        className="font-sans text-[12px] opacity-60 hover:underline"
                      >
                        Copy value
                      </button>
                    </div>
                    <div className="mt-1"><span className="opacity-50">name </span>{String(r.name ?? "")}</div>
                    <div className="break-all"><span className="opacity-50">value </span>{String(r.value ?? "")}</div>
                    {r.priority != null && <div><span className="opacity-50">priority </span>{String(r.priority)}</div>}
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="mt-4 flex gap-2">
            {d.status !== "verified" && (
              <Btn onClick={() => check.mutate()} disabled={check.isPending}>
                {check.isPending ? "Checking…" : "Check now"}
              </Btn>
            )}
            <Btn kind="quiet" onClick={() => remove.mutate({ id: d.id })}>Remove</Btn>
          </div>
        </div>
      )}
    </Section>
  );
}

const Status = ({ status }: { status: string }) => {
  const [text, tint, fg] =
    status === "verified"
      ? ["Verified", "var(--tint-green)", "var(--tint-green-fg)"]
      : status === "failed"
        ? ["Failed", "var(--tint-magenta)", "var(--tint-magenta-fg)"]
        : ["Waiting on DNS", "var(--tint-orange)", "var(--tint-orange-fg)"];
  return (
    <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: tint, color: fg }}>
      {text}
    </span>
  );
};

/* ── google ─────────────────────────────────────────────────────────────────── */

function GoogleSection() {
  const utils = trpc.useUtils();
  const status = trpc.reputation.getGmbStatus.useQuery();
  const sync = trpc.reputation.syncGmbReviews.useMutation({
    onSuccess: () => { utils.reputation.invalidate(); toast.success("Your latest reviews are in"); },
    onError: (e) => toast.error(e.message),
  });
  const connected = Boolean((status.data as Record<string, unknown> | undefined)?.connected);

  return (
    <Section
      id="google"
      title="Google"
      hint="Your reviews and your listing. Connect once and replies can go out from here."
    >
      <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--shell-line)] px-4 py-3.5">
        <div className="min-w-0">
          <p className="text-[13px]">Google Business Profile</p>
          <p className="mt-0.5 truncate text-[12px] opacity-50">
            {status.isLoading
              ? "Checking…"
              : status.isError
                ? "Could not check just now. Try again in a moment."
              : connected
                ? "Connected. New reviews come in by themselves."
                : "Not connected yet."}
          </p>
        </div>
        {status.isError ? null : connected ? (
          <Btn kind="quiet" onClick={() => sync.mutate()} disabled={sync.isPending}>
            {sync.isPending ? "Getting them…" : "Get the latest now"}
          </Btn>
        ) : (
          <a
            href="/api/auth/google/start"
            className="shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium"
            style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}
          >
            Connect
          </a>
        )}
      </div>
    </Section>
  );
}

/* ── brand image fields ─────────────────────────────────────────────────────── */

function useImageUpload() {
  const upload = trpc.business.uploadImage.useMutation();
  const put = async (file: File): Promise<string> => {
    const video = file.type.startsWith("video/");
    if (!file.type.startsWith("image/") && !video) throw new Error("Pick an image or a video.");
    const maxMb = video ? 50 : 8;
    if (file.size > maxMb * 1024 * 1024) throw new Error(`Too large, ${maxMb} MB is the limit.`);
    const contentBase64 = await fileToBase64(file);
    const { url } = await upload.mutateAsync({
      fileName: file.name,
      mimeType: file.type || undefined,
      contentBase64,
    });
    return url;
  };
  return put;
}

function LogoField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const put = useImageUpload();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Field label="Logo">
      <div className="flex items-center gap-3">
        <div
          className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--shell-line)]"
          style={{ background: "var(--shell-hover)" }}
        >
          {value ? (
            <img src={value} alt="" className="h-full w-full object-contain" />
          ) : (
            <i className="ti ti-photo text-[18px] opacity-35" aria-hidden="true" />
          )}
        </div>
        <input
          ref={ref}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (ref.current) ref.current.value = "";
            if (!file) return;
            setBusy(true);
            try { onChange(await put(file)); }
            catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed"); }
            finally { setBusy(false); }
          }}
        />
        <Btn kind="quiet" disabled={busy} onClick={() => ref.current?.click()}>
          {busy ? "Uploading…" : value ? "Replace" : "Upload"}
        </Btn>
        {value && <Btn kind="quiet" onClick={() => onChange("")}>Remove</Btn>}
      </div>
    </Field>
  );
}

function PhotosField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const put = useImageUpload();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Field
      label="Photos and video"
      hint="Your own space, team and work. Used across everything made for you. Photos to 8 MB, video to 50 MB."
    >
      {value.length > 0 && (
        <div className="mb-2.5 grid grid-cols-4 gap-2 sm:grid-cols-6">
          {value.map((url, i) => (
            <div
              key={url + i}
              className="group relative aspect-square overflow-hidden rounded-lg border border-[var(--shell-line)]"
            >
              {/\.(mp4|mov|webm)(\?|$)/i.test(url) ? ( // parse-only: a file name's extension
                <video src={url} className="h-full w-full object-cover" muted />
              ) : (
                <img src={url} alt="" className="h-full w-full object-cover" />
              )}
              <button
                onClick={() => onChange(value.filter((_, j) => j !== i))}
                aria-label="Remove"
                className="absolute right-1 top-1 rounded-md bg-black/60 px-1.5 text-[12px] text-white opacity-0 transition group-hover:opacity-100"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <input
        ref={ref}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          if (ref.current) ref.current.value = "";
          if (!files.length) return;
          setBusy(true);
          const added: string[] = [];
          for (const f of files) {
            try { added.push(await put(f)); }
            catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed"); }
          }
          if (added.length) onChange([...value, ...added]);
          setBusy(false);
        }}
      />
      <Btn kind="quiet" disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? "Uploading…" : "Add photos"}
      </Btn>
    </Field>
  );
}

/* ── the pieces everything is built from ────────────────────────────────────── */

function Section({
  id, title, hint, children,
}: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={`set-${id}`} className="mt-10 scroll-mt-8 border-t border-[var(--shell-line)] pt-7 first:border-0">
      <h2 className="text-[15px] font-medium">{title}</h2>
      {hint && <p className="mt-1 max-w-[56ch] text-[12.5px] leading-relaxed opacity-50">{hint}</p>}
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </section>
  );
}

function Field({
  label, hint, required, children,
}: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[13px] font-medium">
        {label}
        {required && <span className="ml-0.5 opacity-40">*</span>}
      </label>
      {hint && <p className="mt-0.5 text-[12px] leading-relaxed opacity-45">{hint}</p>}
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

const inputClass =
  "w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 text-[14px] text-[var(--shell-fg)] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]";

const TextInput = ({
  value, onChange, placeholder,
}: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <input className={inputClass} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
);

const Area = ({
  value, onChange, placeholder, rows = 4,
}: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number }) => (
  <textarea
    className={`${inputClass} resize-y leading-relaxed`}
    rows={rows}
    value={value}
    placeholder={placeholder}
    onChange={(e) => onChange(e.target.value)}
  />
);

/** A native select, styled down. A custom dropdown here would be chrome for its own sake. */
const Picker = ({
  value, onChange, options,
}: { value: string; onChange: (v: string) => void; options: ReadonlyArray<{ value: string; label: string }> }) => (
  <select className={`${inputClass} cursor-pointer`} value={value} onChange={(e) => onChange(e.target.value)}>
    {options.map((o) => (
      <option key={o.value} value={o.value}>{o.label}</option>
    ))}
  </select>
);

function Btn({
  children, onClick, disabled, kind = "solid",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  kind?: "solid" | "quiet";
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium transition disabled:opacity-40 ${
        kind === "solid" ? "" : "border border-[var(--shell-line)] hover:bg-[var(--shell-hover)]"
      }`}
      style={kind === "solid" ? { background: "var(--shell-send)", color: "var(--shell-send-fg)" } : undefined}
    >
      {children}
    </button>
  );
}
