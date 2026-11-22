import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { Phone, Loader2, Clock, ChevronDown, ChevronUp, Trash2, PhoneIncoming, AlertCircle, Search, Check, Copy } from "lucide-react";

// Outcomes that still need a human to do something next.
const FOLLOW_UP = new Set(["Callback requested", "Message taken", "Appointment booked"]);

const OUTCOME_STYLE: Record<string, string> = {
  "Appointment booked": "text-green-500 border-green-500/30 bg-green-500/10",
  "Callback requested": "text-amber-500 border-amber-500/30 bg-amber-500/10",
  "Message taken": "text-amber-500 border-amber-500/30 bg-amber-500/10",
  "Question answered": "text-blue-400 border-blue-500/30 bg-blue-500/10",
  "Transferred to human": "text-purple-400 border-purple-500/30 bg-purple-500/10",
  "No action needed": "text-muted-foreground border-border bg-muted",
};

// US carriers only. "gsm" = standard GSM forwarding codes (AT&T / T-Mobile and the
// MVNOs that ride those networks). "verizon" = Verizon-family *72/*71/*73 codes.
const US_CARRIERS: { name: string; family: "gsm" | "verizon"; note?: string }[] = [
  { name: "AT&T", family: "gsm" },
  { name: "T-Mobile", family: "gsm" },
  { name: "Verizon", family: "verizon" },
  { name: "US Cellular", family: "verizon" },
  { name: "Cricket Wireless", family: "gsm" },
  { name: "Metro by T-Mobile", family: "gsm" },
  { name: "Boost Mobile", family: "gsm" },
  { name: "Mint Mobile", family: "gsm" },
  { name: "Consumer Cellular", family: "gsm" },
  { name: "Spectrum Mobile", family: "verizon" },
  { name: "Xfinity Mobile", family: "verizon" },
  { name: "Google Fi", family: "gsm", note: "You can also set call forwarding directly in the Google Fi app." },
  { name: "Visible", family: "verizon", note: "Visible may require setting forwarding in the Visible app." },
  { name: "Straight Talk", family: "gsm", note: "Codes follow the network printed on your SIM (AT&T/T-Mobile/Verizon)." },
  { name: "TracFone", family: "gsm", note: "Codes follow the network printed on your SIM (AT&T/T-Mobile/Verizon)." },
];

function carrierCodes(family: "gsm" | "verizon", rawNum: string, seconds: number) {
  if (family === "verizon") {
    // Verizon-family *7x codes are dialed with plain digits (no "+"): e.g. *71 16185075214.
    // The no-answer ring time is set by Verizon's default (not settable in the dial code).
    const num = (rawNum || "").replace(/[^\d]/g, ""); // parse-only: the digits of a number
    return [
      { label: "Forward unanswered calls (recommended)", code: `*71${num}`, hint: "Rings your phone first; Verizon forwards after its default (~25s). Change it in My Verizon." },
      { label: "Forward all calls", code: `*72${num}`, hint: "AI answers every call immediately" },
      { label: "Turn forwarding off", code: `*73`, hint: "" },
    ];
  }
  // GSM codes accept the full E.164 number (the "+" is fine). The trailing **<seconds>
  // sets the no-answer ring time (5–30s, in steps of 5) before it forwards.
  const num = (rawNum || "").replace(/[^\d+]/g, ""); // parse-only: the digits of a number
  return [
    { label: "Forward unanswered calls (recommended)", code: `**61*${num}**${seconds}#`, hint: `Rings your phone for ${seconds}s (~${Math.max(1, Math.round(seconds / 5))} rings), then the AI picks up` },
    { label: "Forward all calls", code: `**21*${num}#`, hint: "AI answers every call immediately" },
    { label: "Turn forwarding off", code: `##002#`, hint: "" },
  ];
}

function timeAgo(d: Date): string {
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString();
}

/** Parse the stored summary (headline + "• " bullets + "➡️ Next:" line). */
function parseSummary(summary: string) {
  const lines = summary.split("\n").map((l) => l.trim()).filter(Boolean);
  return {
    headline: lines.find((l) => !l.startsWith("•") && !l.startsWith("➡️")) ?? "",
    bullets: lines.filter((l) => l.startsWith("•")).map((l) => l.replace(/^•\s*/, "")), // parse-only: our own stored summary format
    action: lines.find((l) => l.startsWith("➡️"))?.replace(/^➡️\s*Next:\s*/, "") ?? "", // parse-only: our own stored summary format
  };
}

function CallSummary({ summary }: { summary: string }) {
  const { headline, bullets, action } = parseSummary(summary);
  return (
    <div className="space-y-2.5">
      {headline && <p className="text-sm font-medium text-foreground">{headline}</p>}
      {bullets.length > 0 && (
        <ul className="space-y-1">
          {bullets.map((b, i) => (
            <li key={i} className="text-sm text-muted-foreground flex gap-2">
              <span className="text-blue-400 shrink-0">•</span>
              <span className="min-w-0">{b}</span>
            </li>
          ))}
        </ul>
      )}
      {action && (
        <div className="flex items-start gap-2 text-sm font-medium text-amber-600 dark:text-amber-400 bg-amber-500/5 border border-amber-500/20 rounded-lg p-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="min-w-0"><span className="opacity-80">Do next:</span> {action}</span>
        </div>
      )}
    </div>
  );
}

function CallHeader({ call }: { call: any }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-full bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0">
          <PhoneIncoming className="w-4 h-4 text-blue-400" />
        </div>
        <div className="min-w-0">
          <p className="font-medium text-sm truncate">{call.callerName ?? "Unknown caller"}</p>
          <p className="text-xs text-muted-foreground truncate">{call.callerPhone ?? "Unknown number"}</p>
        </div>
      </div>
      <div className="text-right shrink-0">
        <Badge variant="outline" className={`text-xs ${OUTCOME_STYLE[call.actionTaken] ?? "text-blue-400 border-blue-500/30"}`}>{call.actionTaken}</Badge>
        <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1 justify-end">
          <Clock className="w-3 h-3" />
          {timeAgo(new Date(call.createdAt))}{call.duration ? ` · ${call.duration}s` : ""}
        </p>
      </div>
    </div>
  );
}

/** Searchable US-carrier forwarding setup shown inside the "Setup" panel. */
function ForwardingSetup({ forwardTo }: { forwardTo: string }) {
  const [query, setQuery] = useState("");
  const [carrier, setCarrier] = useState<(typeof US_CARRIERS)[number] | null>(null);
  const [open, setOpen] = useState(false);
  const [seconds, setSeconds] = useState(20); // no-answer ring time before forwarding (GSM)

  const num = forwardTo || "your forwarding number";
  const matches = US_CARRIERS.filter((c) => c.name.toLowerCase().includes(query.toLowerCase())); // parse-only: the person's own search box: shows every carrier holding the typed text; picks nothing

  const copy = (text: string) => { navigator.clipboard?.writeText(text); toast.success("Copied"); };

  return (
    <div className="space-y-4 text-sm">
      <div>
        <p className="text-muted-foreground">Forward your business line to your AI receptionist's number:</p>
        <div className="mt-1.5 flex items-center gap-2">
          <span className="font-mono font-semibold text-foreground bg-secondary px-2.5 py-1.5 rounded-md">{forwardTo || "Not set yet"}</span>
          {forwardTo && (
            <button onClick={() => copy(forwardTo)} className="text-xs text-blue-400 hover:underline flex items-center gap-1"><Copy className="w-3 h-3" /> Copy</button>
          )}
        </div>
      </div>

      <div className="relative">
        <p className="text-muted-foreground mb-1.5">Find your mobile carrier for the exact forwarding code:</p>
        <div className="relative">
          <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search US carriers (AT&T, Verizon, T-Mobile…)"
            value={carrier ? carrier.name : query}
            onFocus={() => { setOpen(true); if (carrier) { setCarrier(null); setQuery(""); } }}
            onChange={(e) => { setQuery(e.target.value); setCarrier(null); setOpen(true); }}
          />
        </div>
        {open && !carrier && (
          <div className="absolute z-10 mt-1 w-full max-h-56 overflow-y-auto rounded-md border border-border bg-popover shadow-lg divide-y divide-border/50">
            {matches.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">No US carrier matches "{query}".</p>
            ) : matches.map((c) => (
              <button key={c.name} onMouseDown={(e) => e.preventDefault()} onClick={() => { setCarrier(c); setOpen(false); }}
                className="w-full text-left px-3 py-2 hover:bg-muted/50 flex items-center justify-between">
                <span>{c.name}</span>
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{c.family === "verizon" ? "Verizon network" : "GSM network"}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* How "forward unanswered" actually works, carrier-side, no callback */}
      <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 p-3 text-xs text-muted-foreground space-y-1.5">
        <p className="text-blue-400 font-medium">How "forward unanswered calls" works</p>
        <p>A customer calls your business number → <span className="text-foreground">your phone rings first</span>. If you don't pick up within the time you set, your carrier automatically passes that same live call to your AI receptionist, which answers it. Calls you <span className="text-foreground">do</span> answer ring through to you as normal.</p>
      </div>

      {carrier && (
        <div className="rounded-lg border border-border bg-secondary/40 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-foreground font-medium"><Check className="w-4 h-4 text-green-500" /> {carrier.name}</div>

          {/* Ring-time selector (GSM only, the timer is encoded in the dial code) */}
          {carrier.family === "gsm" && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Ring my phone for</span>
              <select aria-label="Choose an option"
                value={seconds}
                onChange={(e) => setSeconds(Number(e.target.value))}
                className="bg-background border border-border rounded px-2 py-1 text-foreground"
              >
                {[5, 10, 15, 20, 25, 30].map((s) => (
                  <option key={s} value={s}>{s} seconds (~{Math.max(1, Math.round(s / 5))} rings)</option>
                ))}
              </select>
              <span className="text-muted-foreground">before the AI picks up</span>
            </div>
          )}

          <p className="text-xs text-muted-foreground">Dial one of these from your business phone:</p>
          {carrierCodes(carrier.family, num, seconds).map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-foreground">{row.label}</p>
                {row.hint && <p className="text-[11px] text-muted-foreground">{row.hint}</p>}
              </div>
              <button onClick={() => copy(row.code)} className="font-mono text-xs bg-background border border-border rounded px-2 py-1 hover:border-blue-500/50 flex items-center gap-1.5 shrink-0">
                {row.code} <Copy className="w-3 h-3 text-muted-foreground" />
              </button>
            </div>
          ))}
          {carrier.note && <p className="text-[11px] text-amber-500">{carrier.note}</p>}

          {/* Worked example so the owner knows exactly what to expect */}
          <div className="border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span className="text-foreground font-medium">Example:</span>{" "}
            {carrier.family === "gsm"
              ? <>Dialing <span className="font-mono text-foreground">**61*{(num || "").replace(/[^\d+]/g, "") /* parse-only: the digits of a phone number */}**{seconds}#</span> means: your phone rings for {seconds}s (~{Math.max(1, Math.round(seconds / 5))} rings); if you don't answer, the call is handed to your AI. You'll hear a short confirmation tone after dialing.</>
              : <>Dialing <span className="font-mono text-foreground">*71{(num || "").replace(/[^\d]/g, "") /* parse-only: the digits of a phone number */}</span> turns on "forward when unanswered." Verizon decides the ring time (~25s); to change it, open the My Verizon app → Call Forwarding. You'll hear a confirmation tone after dialing.</>}
          </div>
        </div>
      )}

      <p className="text-[11px] text-muted-foreground">
        Tip: "Forward unanswered calls" is best, your phone rings first and the AI only picks up missed calls. To stop forwarding later, dial the "Turn forwarding off" code.
      </p>
    </div>
  );
}

export default function ReceptionistPage() {
  const { isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();
  const [showSetup, setShowSetup] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const utils = trpc.useUtils();

  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  const callLogs = trpc.receptionist.getCallLogs.useQuery(undefined, { enabled: !!business.data });
  const forwarding = trpc.receptionist.getForwardingInfo.useQuery(undefined, { enabled: !!business.data });

  const clearLogs = trpc.receptionist.clearCallLogs.useMutation({
    onSuccess: (d) => {
      utils.receptionist.getCallLogs.invalidate();
      setConfirmClear(false);
      toast.success(`Cleared ${d.removed} call${d.removed !== 1 ? "s" : ""}`);
    },
    onError: (e) => toast.error(e.message),
  });

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (!isAuthenticated) return <div className="min-h-screen flex items-center justify-center"><Button asChild><a href="/signin?return=%2Freceptionist">Sign In</a></Button></div>;
  if (!business.isLoading && !business.data) { navigate("/onboarding"); return null; }

  const calls = callLogs.data ?? [];
  const latest = calls[0];
  const earlier = calls.slice(1);
  const followUps = calls.filter((c) => FOLLOW_UP.has(c.actionTaken ?? "")).length;

  return (
    <DashboardLayout>
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-bold flex items-center gap-2"><Phone className="w-5 h-5 text-blue-400" /> AI Receptionist</h1>
          <p className="text-sm text-muted-foreground">Answers your calls 24/7, captures every detail, and tells you what to do next</p>
        </div>
        <span className="flex items-center gap-2 text-xs font-medium text-green-500 bg-green-500/10 border border-green-500/30 rounded-full px-3 py-1.5">
          <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" /> Live
        </span>
      </header>

      <div className="p-6 space-y-5">
        {/* Compact status strip + collapsible carrier setup */}
        <div className="bg-card border border-border rounded-xl">
          <div className="flex items-center justify-between gap-3 p-3.5">
            <p className="text-sm text-muted-foreground">
              Forward your line to <span className="font-mono font-medium text-foreground">{forwarding.data?.forwardTo || "your forwarding number"}</span> and the AI answers 24/7.
            </p>
            <button onClick={() => setShowSetup((v) => !v)} className="text-xs text-blue-400 hover:underline flex items-center gap-1 shrink-0">
              Setup {showSetup ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>
          {showSetup && (
            <div className="border-t border-border p-3.5">
              <ForwardingSetup forwardTo={forwarding.data?.forwardTo ?? ""} />
            </div>
          )}
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-2xl font-bold leading-none">{calls.length}</p>
            <p className="text-xs text-muted-foreground mt-1.5">Calls handled</p>
          </div>
          <div className={`bg-card border rounded-xl p-4 ${followUps > 0 ? "border-amber-500/40" : "border-border"}`}>
            <p className={`text-2xl font-bold leading-none ${followUps > 0 ? "text-amber-500" : ""}`}>{followUps}</p>
            <p className="text-xs text-muted-foreground mt-1.5">Need follow-up</p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-2xl font-bold leading-none">{latest ? timeAgo(new Date(latest.createdAt)) : "-"}</p>
            <p className="text-xs text-muted-foreground mt-1.5">Last call</p>
          </div>
        </div>

        {/* Latest call, front and center */}
        {callLogs.isLoading ? (
          <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : !latest ? (
          <div className="text-center py-12 border border-dashed border-border rounded-xl">
            <Phone className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
            <p className="text-muted-foreground">No calls yet.</p>
            <p className="text-xs text-muted-foreground mt-1">When someone calls, their summary and next steps show up here.</p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-blue-400" /> Latest call</h3>
              {confirmClear ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Delete all {calls.length} call{calls.length !== 1 ? "s" : ""}?</span>
                  <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => clearLogs.mutate()} disabled={clearLogs.isPending}>
                    {clearLogs.isPending ? "Clearing…" : "Yes, clear"}
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setConfirmClear(false)}>Cancel</Button>
                </div>
              ) : (
                <button onClick={() => setConfirmClear(true)} className="text-xs text-muted-foreground hover:text-red-500 flex items-center gap-1">
                  <Trash2 className="w-3.5 h-3.5" /> Clear history
                </button>
              )}
            </div>
            <div className="bg-card border border-blue-500/30 ring-1 ring-blue-500/10 rounded-xl p-5 space-y-3">
              <CallHeader call={latest} />
              {latest.summary && <div className="pt-1"><CallSummary summary={latest.summary} /></div>}
            </div>

            {/* Earlier calls, compact, expand on click */}
            {earlier.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold text-sm text-muted-foreground">Earlier calls ({earlier.length})</h3>
                {earlier.map((call) => {
                  const isOpen = expandedId === call.id;
                  return (
                    <div key={call.id} className="bg-card border border-border rounded-xl overflow-hidden">
                      <button onClick={() => setExpandedId(isOpen ? null : call.id)} className="w-full p-4 flex items-center justify-between gap-3 hover:bg-muted/20 transition-colors text-left">
                        <div className="min-w-0 flex-1"><CallHeader call={call} /></div>
                        {isOpen ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />}
                      </button>
                      {isOpen && call.summary && (
                        <div className="border-t border-border p-4 bg-muted/10"><CallSummary summary={call.summary} /></div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
