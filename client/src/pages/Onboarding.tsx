import { useAuth } from "@/_core/hooks/useAuth";
import { ConnectionsList } from "@/shell/Connections";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { zoneOptions } from "@shared/timeZones";
import { trpc } from "@/lib/trpc";
import {
  ArrowRight, ArrowLeft, Loader2, Search, Building2, Star, Check,
  Phone, MessageSquare, Megaphone, Globe, Repeat2, CalendarClock, Users,
  Sparkles, PartyPopper,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

// ─── Option catalogs (all clickable, nothing to type) ────────────────────────
const GOALS = [
  { key: "more_customers", label: "Get more customers", icon: Users },
  { key: "never_miss_call", label: "Never miss a call", icon: Phone },
  { key: "more_reviews", label: "Get more 5-star reviews", icon: Star },
  { key: "ai_visibility", label: "Show up on Google & AI search", icon: Globe },
  { key: "fill_slow_days", label: "Fill slow days", icon: CalendarClock },
  { key: "win_back", label: "Win back past customers", icon: Repeat2 },
  { key: "more_bookings", label: "Get more bookings", icon: CalendarClock },
  { key: "build_loyalty", label: "Build loyalty & referrals", icon: Repeat2 },
];
const TOOLS_USED = ["Square", "Toast", "Mindbody", "Calendly", "Mailchimp", "Instagram", "Google Business", "Nothing yet"];
const HELP_WITH = [
  { key: "receptionist", label: "Answering calls", icon: Phone },
  { key: "reviews", label: "Reviews & reputation", icon: Star },
  { key: "campaigns", label: "Email & text marketing", icon: Megaphone },
  { key: "social", label: "Social media", icon: MessageSquare },
  { key: "geo", label: "Getting found online", icon: Globe },
  { key: "reviewRequests", label: "Winning back customers", icon: Repeat2 },
];
const TONES = [
  { key: "friendly", label: "Friendly & warm" },
  { key: "professional", label: "Professional" },
  { key: "playful", label: "Playful & fun" },
  { key: "luxury", label: "Upscale & polished" },
];
const RADII = [1, 3, 5, 10, 25];
const LANGS = [
  { key: "en", label: "English" },
  { key: "es", label: "Spanish" },
  { key: "zh", label: "Chinese" },
  { key: "vi", label: "Vietnamese" },
];
const TOOL_LABEL: Record<string, string> = {
  receptionist: "AI Receptionist", reviews: "Reputation", reviewRequests: "Review Requests",
  campaigns: "Marketing", geo: "AI Visibility", social: "Social",
};

const TOTAL_STEPS = 7;

function toggle(arr: string[], key: string): string[] {
  // parse-only: membership in a typed list of ids, keys or enum values
  return arr.includes(key) ? arr.filter((k) => k !== key) : [...arr, key];
}

function Choice({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left rounded-xl border p-4 transition-all ${
        selected ? "border-primary bg-primary/10 ring-1 ring-primary" : "border-border bg-card hover:border-primary/40"
      }`}
    >
      {children}
    </button>
  );
}

export default function OnboardingPage() {
  const { isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const [step, setStep] = useState(1);

  const [profile, setProfile] = useState<any>({
    placeId: "", name: "", vertical: "", industry: "other", website: "", phone: "",
    email: "", address: "", timezone: "", hours: [] as string[], googleRating: "", googleReviewCount: 0, googlePhotoUrl: "",
  });
  const [goals, setGoals] = useState<string[]>([]);
  const [toolsUsed, setToolsUsed] = useState<string[]>([]);
  const [toolsWanted, setToolsWanted] = useState<string[]>([]);
  const [brandTone, setBrandTone] = useState("friendly");
  const [radius, setRadius] = useState(5);
  const [channels, setChannels] = useState<{ sms: boolean; email: boolean }>({ sms: true, email: true });
  const [languages, setLanguages] = useState<string[]>(["en"]);

  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);
  const suggestions = trpc.onboarding.searchBusiness.useQuery(
    { query: debounced },
    { enabled: isAuthenticated && debounced.trim().length >= 3 },
  );
  const utils = trpc.useUtils();
  const [pickingPlace, setPickingPlace] = useState(false);

  const saveProfile = trpc.onboarding.saveProfile.useMutation();
  const generateStrategy = trpc.onboarding.generateStrategy.useMutation();
  const complete = trpc.onboarding.complete.useMutation({
    onSuccess: () => { toast.success("Your 14-day trial is live, your crew is on it!"); navigate("/dashboard"); },
    onError: (e) => toast.error(e.message),
  });

  // Resume where the owner left off, never restart a completed onboarding at step 1.
  // If they've already finished, bounce to the dashboard (unless ?redo=1 for an
  // intentional re-run). Otherwise jump to their saved step + rehydrate answers.
  const existingBiz = trpc.business.getMine.useQuery();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const b = existingBiz.data as any;
    if (!b || hydrated) return;
    setHydrated(true);
    // parse-only: our own URL query flag
    const redo = typeof window !== "undefined" && window.location.search.includes("redo");
    if (b.onboardingCompletedAt && !redo) { navigate("/dashboard"); return; }
    // Redo = keep the business as-is, jump back to the Goals step (3) so they can adjust
    // goals and regenerate the plan, not resume on the final strategy screen.
    if (redo) setStep(3);
    else if (b.onboardingStep && b.onboardingStep > 1) setStep(Math.min(b.onboardingStep, TOTAL_STEPS));
    setProfile((p: any) => ({
      ...p,
      name: b.name ?? p.name, vertical: b.vertical ?? p.vertical, industry: b.industry ?? p.industry,
      website: b.website ?? p.website, phone: b.phone ?? p.phone, email: b.email ?? p.email, address: b.address ?? p.address,
      timezone: (b as { timezone?: string | null }).timezone ?? p.timezone,
    }));
    if (Array.isArray(b.goals)) setGoals(b.goals);
    if (Array.isArray(b.toolsUsed)) setToolsUsed(b.toolsUsed);
    if (Array.isArray(b.toolsWanted)) setToolsWanted(b.toolsWanted);
    if (b.brandTone) setBrandTone(b.brandTone);
    if (typeof b.serviceRadiusMiles === "number") setRadius(b.serviceRadiusMiles);
  }, [existingBiz.data, hydrated, navigate]);

  async function pickBusiness(placeId: string) {
    setPickingPlace(true);
    try {
      const d: any = await utils.onboarding.getPlaceDetails.fetch({ placeId });
      if (d) {
        setProfile((p: any) => ({
          ...p, placeId: d.placeId, name: d.name, vertical: d.vertical, industry: d.industry,
          website: d.website, phone: d.phone, address: d.address, hours: d.hours,
          googleRating: d.rating, googleReviewCount: d.reviewCount, googlePhotoUrl: d.photoUrl,
        }));
      }
      setStep(2);
    } catch {
      toast.error("Couldn't pull that business, you can enter details manually.");
      setStep(2);
    } finally {
      setPickingPlace(false);
    }
  }

  async function saveAnd(nextStep: number, patch: any) {
    try {
      await saveProfile.mutateAsync({ ...patch, onboardingStep: nextStep });
      setStep(nextStep);
    } catch (e: any) {
      toast.error(e.message ?? "Something went wrong saving.");
    }
  }

  useEffect(() => {
    if (step === 6 && !generateStrategy.data && !generateStrategy.isPending) {
      generateStrategy.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const pct = useMemo(() => Math.round(((step - 1) / (TOTAL_STEPS - 1)) * 100), [step]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <div className="sticky top-0 z-10 bg-background/90 backdrop-blur border-b border-border">
        <div className="max-w-2xl mx-auto px-5 py-4">
          <div className="flex items-center justify-between text-sm text-muted-foreground mb-2">
            <span className="font-semibold text-foreground">Set up Cram</span>
            <div className="flex items-center gap-3">
              <span>Step {step} of {TOTAL_STEPS}</span>
              {/* "Later" is offered on EVERY step, setup must never hold the app
                  hostage. Before the profile is captured (steps 1-2) the dashboard
                  shows a friendly finish-setup card (Cockpit + Dashboard both handle
                  the no-business state), so deferring is always safe, never a wall. */}
              <button
                type="button"
                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
                onClick={() => { window.location.href = "/dashboard"; }}
              >
                I'll do this later
              </button>
            </div>
          </div>
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-primary transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      <div className="flex-1 max-w-2xl w-full mx-auto px-5 py-8">
        {step === 1 && (
          <div>
            <h1 className="text-2xl font-bold mb-1">Let's find your business</h1>
            <p className="text-muted-foreground mb-6">We'll pull your info from Google so you don't have to type it.</p>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3.5 text-muted-foreground" />
              <Input
                autoFocus value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Start typing your business name…" className="pl-9 h-12"
              />
            </div>
            <div className="mt-2 rounded-xl border border-border divide-y divide-border overflow-hidden">
              {suggestions.isFetching && (
                <div className="p-4 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Searching…</div>
              )}
              {(suggestions.data ?? []).map((s: any) => (
                <button key={s.placeId} onClick={() => pickBusiness(s.placeId)} disabled={pickingPlace}
                  className="w-full text-left p-4 hover:bg-muted flex items-start gap-3">
                  <Building2 className="w-4 h-4 mt-0.5 text-primary shrink-0" />
                  <span>
                    <span className="block font-medium">{s.primary}</span>
                    <span className="block text-sm text-muted-foreground">{s.secondary}</span>
                  </span>
                </button>
              ))}
            </div>
            <button onClick={() => setStep(2)} className="mt-4 text-sm text-primary hover:underline">
              Can't find it? Enter details manually →
            </button>
          </div>
        )}

        {step === 2 && (
          <div>
            <h1 className="text-2xl font-bold mb-1">Confirm your details</h1>
            <p className="text-muted-foreground mb-6">Pulled from Google, edit anything that's off.</p>
            {profile.googlePhotoUrl && (
              <img src={profile.googlePhotoUrl} alt="" className="w-full h-40 object-cover rounded-xl mb-4 border border-border" />
            )}
            {(profile.googleRating || profile.googleReviewCount) ? (
              <div className="flex items-center gap-1.5 text-sm mb-4">
                <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                <span className="font-semibold">{profile.googleRating || "-"}</span>
                <span className="text-muted-foreground">({profile.googleReviewCount} Google reviews)</span>
              </div>
            ) : null}
            <div className="space-y-3">
              <Field label="Business name"><Input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
              <Field label="Type of business"><Input value={profile.vertical} onChange={(e) => setProfile({ ...profile, vertical: e.target.value })} placeholder="e.g. dental practice, gym, salon" /></Field>
              <Field label="Address"><Input value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Phone"><Input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field>
                <Field label="Website"><Input value={profile.website} onChange={(e) => setProfile({ ...profile, website: e.target.value })} /></Field>
              </div>
              <Field label="Contact email (required, where customer replies go)"><Input value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} placeholder="you@example.com" /></Field>
              {/* His time zone, asked (Rule 4, BUILD-1031): nothing is picked for him, and nothing is scheduled or dated until it is set. */}
              <Field label="Time zone (required, every day and time it schedules is in it)">
                <Select value={profile.timezone || undefined} onValueChange={(v) => setProfile({ ...profile, timezone: v })}>
                  <SelectTrigger><SelectValue placeholder="Pick your time zone" /></SelectTrigger>
                  <SelectContent>
                    {zoneOptions().map((z) => <SelectItem key={z.value} value={z.value}>{z.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Nav onBack={() => setStep(1)} onNext={() => saveAnd(3, {
              name: profile.name, vertical: profile.vertical, industry: profile.industry, address: profile.address,
              phone: profile.phone, website: profile.website, email: profile.email, googlePlaceId: profile.placeId, timezone: profile.timezone,
              hours: profile.hours, googleRating: profile.googleRating, googleReviewCount: profile.googleReviewCount,
              googlePhotoUrl: profile.googlePhotoUrl,
            // parse-only: email address syntax
            })} nextDisabled={!profile.name.trim() || !profile.timezone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email.trim())} loading={saveProfile.isPending} />
          </div>
        )}

        {step === 3 && (
          <div>
            <h1 className="text-2xl font-bold mb-1">What matters most right now?</h1>
            <p className="text-muted-foreground mb-6">Pick as many as you like, we'll build your plan around these.</p>
            <div className="grid grid-cols-2 gap-3">
              {GOALS.map((g) => (
                <Choice key={g.key} selected={/* parse-only: membership in a typed list of ids, keys or enum values */ goals.includes(g.key)} onClick={() => setGoals(toggle(goals, g.key))}>
                  <div className="flex items-center gap-2.5">
                    <g.icon className={/* parse-only: membership in a typed list of ids, keys or enum values */ `w-5 h-5 ${goals.includes(g.key) ? "text-primary" : "text-muted-foreground"}`} />
                    <span className="font-medium text-sm">{g.label}</span>
                  </div>
                </Choice>
              ))}
            </div>
            <Nav onBack={() => setStep(2)} onNext={() => setStep(4)} nextDisabled={goals.length === 0} />
          </div>
        )}

        {step === 4 && (
          <div>
            <h1 className="text-2xl font-bold mb-1">What do you use today?</h1>
            <p className="text-muted-foreground mb-6">So we fit into how you already work.</p>
            <div className="flex flex-wrap gap-2 mb-8">
              {TOOLS_USED.map((t) => (
                <button key={t} onClick={() => setToolsUsed(toggle(toolsUsed, t))}
                  className={/* parse-only: membership in a typed list of ids, keys or enum values */ `rounded-full border px-4 py-2 text-sm transition-all ${toolsUsed.includes(t) ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card hover:border-primary/40 text-muted-foreground"}`}>
                  {t}
                </button>
              ))}
            </div>
            <h2 className="font-semibold mb-3">What would you like us to handle?</h2>
            <div className="grid grid-cols-2 gap-3">
              {HELP_WITH.map((h) => (
                <Choice key={h.key} selected={/* parse-only: membership in a typed list of ids, keys or enum values */ toolsWanted.includes(h.key)} onClick={() => setToolsWanted(toggle(toolsWanted, h.key))}>
                  <div className="flex items-center gap-2.5">
                    <h.icon className={/* parse-only: membership in a typed list of ids, keys or enum values */ `w-5 h-5 ${toolsWanted.includes(h.key) ? "text-primary" : "text-muted-foreground"}`} />
                    <span className="font-medium text-sm">{h.label}</span>
                  </div>
                </Choice>
              ))}
            </div>
            <Nav onBack={() => setStep(3)} onNext={() => setStep(5)} />
          </div>
        )}

        {step === 5 && (
          <div>
            <h1 className="text-2xl font-bold mb-1">A few preferences</h1>
            <p className="text-muted-foreground mb-6">How should your crew sound and who should it reach?</p>

            <h2 className="font-semibold mb-3">Brand tone</h2>
            <div className="grid grid-cols-2 gap-3 mb-6">
              {TONES.map((t) => (
                <Choice key={t.key} selected={brandTone === t.key} onClick={() => setBrandTone(t.key)}>
                  <span className="font-medium text-sm">{t.label}</span>
                </Choice>
              ))}
            </div>

            <h2 className="font-semibold mb-3">Service radius</h2>
            <div className="flex flex-wrap gap-2 mb-6">
              {RADII.map((r) => (
                <button key={r} onClick={() => setRadius(r)}
                  className={`rounded-full border px-4 py-2 text-sm ${radius === r ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/40 text-muted-foreground"}`}>
                  {r} mi
                </button>
              ))}
            </div>

            <h2 className="font-semibold mb-3">Reach customers by</h2>
            <div className="flex gap-3 mb-6">
              {(["sms", "email"] as const).map((c) => (
                <Choice key={c} selected={channels[c]} onClick={() => setChannels({ ...channels, [c]: !channels[c] })}>
                  <div className="flex items-center gap-2"><Check className={`w-4 h-4 ${channels[c] ? "text-primary" : "text-transparent"}`} /><span className="font-medium text-sm">{c === "sms" ? "Text (SMS)" : "Email"}</span></div>
                </Choice>
              ))}
            </div>

            <h2 className="font-semibold mb-3">Languages</h2>
            <div className="flex flex-wrap gap-2">
              {LANGS.map((l) => (
                <button key={l.key} onClick={() => setLanguages(toggle(languages, l.key))}
                  className={/* parse-only: membership in a typed list of ids, keys or enum values */ `rounded-full border px-4 py-2 text-sm ${languages.includes(l.key) ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/40 text-muted-foreground"}`}>
                  {l.label}
                </button>
              ))}
            </div>

            <Nav onBack={() => setStep(4)} loading={saveProfile.isPending} onNext={() => saveAnd(6, {
              goals, toolsUsed, toolsWanted, brandTone, serviceRadiusMiles: radius, preferredChannels: channels, languages,
            })} nextLabel="Build my strategy" />
          </div>
        )}

        {step === 6 && (
          <div>
            <div className="flex items-center gap-2 mb-1"><Sparkles className="w-5 h-5 text-primary" /><h1 className="text-2xl font-bold">Your strategy</h1></div>
            {generateStrategy.isPending && (
              <div className="py-16 text-center text-muted-foreground">
                <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-primary" />
                Building a plan tailored to {profile.name || "your business"}…
              </div>
            )}
            {generateStrategy.data && (
              <>
                <p className="text-muted-foreground mb-6">{generateStrategy.data.strategy?.summary}</p>
                <div className="space-y-3">
                  {generateStrategy.data.items.map((it: any, i: number) => (
                    <div key={it.id} className="rounded-xl border border-border bg-card p-4 flex items-start gap-3">
                      <div className="w-7 h-7 rounded-lg bg-primary/15 text-primary flex items-center justify-center text-sm font-bold shrink-0">{i + 1}</div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold">{it.title}</span>
                          {it.tool && <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{TOOL_LABEL[it.tool] ?? it.tool}</span>}
                          <PriorityDot p={it.priority} />
                        </div>
                        {it.description && <p className="text-sm text-muted-foreground mt-1">{it.description}</p>}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-4">You and your Cram team can add to this anytime.</p>
              </>
            )}
            {generateStrategy.isError && (
              <div className="py-8 text-center">
                <p className="text-muted-foreground mb-3">Couldn't build the strategy just now.</p>
                <Button variant="outline" onClick={() => generateStrategy.mutate()}>Try again</Button>
              </div>
            )}
            <Nav onBack={() => setStep(5)} onNext={() => setStep(7)} nextDisabled={!generateStrategy.data} nextLabel="Looks great" />
          </div>
        )}

        {step === 7 && (
          <div className="text-center py-8">
            <div className="w-16 h-16 rounded-2xl bg-primary/15 text-primary flex items-center justify-center mx-auto mb-6"><PartyPopper className="w-8 h-8" /></div>
            <h1 className="text-2xl font-bold mb-2">You're all set, {profile.name || "let's go"}!</h1>
            <p className="text-muted-foreground mb-8 max-w-md mx-auto">
              Start your <strong className="text-foreground">14-day free trial</strong>, no card needed. Your crew begins working on your strategy right away, and every action is approved by you.
            </p>
            <Button size="lg" className="h-12 px-8" disabled={complete.isPending} onClick={() => complete.mutate()}>
              {complete.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Start my free trial <ArrowRight className="w-4 h-4 ml-1.5" /></>}
            </Button>
            <button onClick={() => setStep(6)} className="block mx-auto mt-4 text-sm text-muted-foreground hover:text-foreground">← Back to my strategy</button>

            {/* Bring in what he already has (New feature 84): the same list as Settings, Connections.
                A press finishes sign-up first, then goes where the button leads. Skipping is fine:
                it stays in Settings. */}
            <div className="mt-10 text-left">
              <h2 className="text-lg font-semibold">Bring in what you already have</h2>
              <p className="mt-1 mb-4 text-sm text-muted-foreground">Optional. Each one is also in Settings, under Connections, whenever you want it.</p>
              <ConnectionsList onPress={(a) => {
                const target = a.href ?? a.go ?? (a.say ? "/app" : "/app/settings#connections");
                complete.mutate(undefined, { onSuccess: () => { window.location.href = target; } });
              }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-muted-foreground mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}

function PriorityDot({ p }: { p: string }) {
  const color = p === "urgent" ? "bg-red-500" : p === "high" ? "bg-amber-500" : p === "low" ? "bg-slate-400" : "bg-emerald-500";
  return <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><span className={`w-1.5 h-1.5 rounded-full ${color}`} />{p}</span>;
}

function Nav({ onBack, onNext, nextDisabled, loading, nextLabel = "Continue" }: {
  onBack?: () => void; onNext: () => void; nextDisabled?: boolean; loading?: boolean; nextLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between mt-8">
      {onBack ? (
        <Button variant="ghost" onClick={onBack}><ArrowLeft className="w-4 h-4 mr-1.5" /> Back</Button>
      ) : <span />}
      <Button onClick={onNext} disabled={nextDisabled || loading} className="min-w-32">
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <>{nextLabel} <ArrowRight className="w-4 h-4 ml-1.5" /></>}
      </Button>
    </div>
  );
}
