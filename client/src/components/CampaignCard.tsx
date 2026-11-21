import { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Streamdown } from "streamdown";
import { Mail, Smartphone, Share2, Send, Loader2, XCircle, CheckCircle2, Trash2, Pencil, ArrowUpRight, Users, Info } from "lucide-react";
import { MorphingDialog, MorphingDialogTrigger, MorphingDialogContainer, MorphingDialogContent, MorphingDialogClose } from "@/components/motion/morphing-dialog";
import { GlowEffect } from "@/components/motion/glow-effect";
import { sameValue } from "@shared/sameValue";

// ── helpers ──────────────────────────────────────────────────────────────────
function monogram(name: string): string {
  return name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "•";
}
// A stand-in name used ONLY in the preview so {customer_name} renders as a person, not
// a raw token. Real sends personalize per recipient, the caption below the frame says so.
const SAMPLE_NAME = "Jordan";
function personalizePreview(content: string): string {
  // parse-only: our own placeholder tokens
  return (content ?? "").replace(/\{customer_name\}|\{first_name\}|\{name\}|\[first name\]|\[name\]/gi, SAMPLE_NAME);
}
function extractSubject(campaign: any): string {
  // parse-only: our own stored format: the subject line we write as "Subject: ..."
  const m = String(campaign.content ?? "").match(/^\s*subject:\s*(.+)$/im);
  if (m) return m[1].trim();
  const first = String(campaign.content ?? "").split("\n").map((s) => s.trim()).filter(Boolean)[0];
  return first || campaign.title || "Untitled campaign";
}

const TYPE_STYLE: Record<string, { cover: string; chip: string; label: string; icon: React.ElementType }> = {
  email: { cover: "from-emerald-500/20 via-emerald-500/5", chip: "bg-emerald-500/15 text-emerald-400", label: "Email", icon: Mail },
  sms: { cover: "from-sky-500/20 via-sky-500/5", chip: "bg-sky-500/15 text-sky-400", label: "SMS", icon: Smartphone },
  social: { cover: "from-violet-500/20 via-violet-500/5", chip: "bg-violet-500/15 text-violet-400", label: "Social", icon: Share2 },
};

const bodyProse = "text-sm leading-relaxed text-foreground/90 [&>*+*]:mt-2 [&_strong]:font-semibold [&_a]:text-primary [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5";

type Props = {
  campaign: any;
  bizName: string;
  segmentName?: string; // the audience this campaign was written for (targeted email)
  segments?: { id: number; name: string; emailCount: number }[]; // saved audiences, for re-targeting
  retarget?: any; // marketer.retargetCampaign mutation (rewrites copy for a new audience)
  autoOpen?: boolean; // deep-link: open this card's dialog on mount (e.g. "change audience" link)
  highlightAudience?: boolean; // deep-link: pulse the audience selector so they find it
  onOpen?: (campaign: any) => void; // called when the card opens (prefills targeted recipients)
  emailCustomers: { id: number; name: string; email: string }[];
  phoneCustomers: { id: number; name: string; phone: string }[];
  selectedEmails: string[]; setSelectedEmails: (v: string[]) => void; recipientEmail: string; setRecipientEmail: (v: string) => void;
  selectedPhones: string[]; setSelectedPhones: (v: string[]) => void; recipientPhone: string; setRecipientPhone: (v: string) => void;
  schedSel: Record<number, string[]>; setSchedSel: React.Dispatch<React.SetStateAction<Record<number, string[]>>>;
  schedAdhoc: Record<number, string>; setSchedAdhoc: React.Dispatch<React.SetStateAction<Record<number, string>>>;
  edits: Record<number, string>; setEdits: React.Dispatch<React.SetStateAction<Record<number, string>>>;
  editingId: number | null; setEditingId: (id: number | null) => void;
  taskByCampaign: Record<number, number>;
  updateCampaign: any; approve: any; reject: any; deleteCampaignM: any; updateSchedRecipients: any; sendScheduledNow: any;
  setDeleteTarget: (t: { id: number; title: string; scheduled: boolean }) => void;
};

/**
 * One campaign, as a standout cover card that morphs into its full action center:
 * read the email → edit it → pick recipients → approve/reject or manage the schedule.
 * The list stays scannable; everything you do to a campaign happens in the focused dialog.
 */
export function CampaignCard(p: Props) {
  const { campaign, bizName } = p;
  // Deep-link "change audience": when this card auto-opens, prefill its recipients and
  // briefly pulse the audience selector so the owner sees where to switch the target.
  const [pulseAudience, setPulseAudience] = useState(!!p.highlightAudience);
  useEffect(() => {
    if (!p.autoOpen) return;
    p.onOpen?.(campaign);
    if (p.highlightAudience) {
      setPulseAudience(true);
      const t = setTimeout(() => setPulseAudience(false), 3200);
      return () => clearTimeout(t);
    }
  }, []); // once, on mount
  const style = TYPE_STYLE[campaign.campaignType] ?? TYPE_STYLE.email;
  const Icon = style.icon;
  const editable = campaign.status === "draft" || campaign.status === "scheduled";
  const draftValue = p.edits[campaign.id] ?? campaign.content ?? "";
  const dirty = draftValue !== campaign.content;
  const editing = editable && p.editingId === campaign.id;
  const isWriting = campaign.status === "scheduled" && !(campaign.content ?? "").trim() && !p.edits[campaign.id];
  const subject = extractSubject(campaign);
  const goal = (campaign.goal ?? "").trim(); // the purpose the owner asked for
  // Precise timestamp so near-identical drafts are distinguishable (which was made when).
  const date = new Date(campaign.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const deleting = p.deleteCampaignM.isPending && p.deleteCampaignM.variables?.campaignId === campaign.id;

  const statusBadge = (
    <Badge variant="outline" className={`text-[10px] ${campaign.status === "sent" ? "text-green-400 border-green-500/30" : campaign.status === "rejected" ? "text-destructive border-destructive/30" : campaign.status === "scheduled" ? "text-sky-400 border-sky-500/30" : "text-yellow-400 border-yellow-500/30"}`}>
      {campaign.status}
    </Badge>
  );

  // ── EMAIL recipients, audience-aware, local selection ──
  // A targeted campaign (segmentId) must send to its AUDIENCE, not "all customers".
  // We resolve the audience's reachable emails and default the recipient list + selection
  // to exactly them; "add other customers" expands to everyone.
  const audienceQ = trpc.segments.recipients.useQuery(
    { segmentId: campaign.segmentId as number },
    { enabled: !!campaign.segmentId && campaign.campaignType === "email" },
  );
  const audienceEmails: string[] | null = campaign.segmentId ? (audienceQ.data?.emails ?? null) : null;
  const targeted = !!audienceEmails;
  const [showAllRecips, setShowAllRecips] = useState(false);
  const [emailSel, setEmailSel] = useState<string[] | null>(null); // null = follow default (audience or all)
  const allEmailAddrs = p.emailCustomers.map((c) => c.email);
  const defaultEmails = audienceEmails ?? allEmailAddrs;
  const effEmails = emailSel ?? defaultEmails;
  // parse-only: membership in a typed list of ids, keys or enum values
  const recipientCustomers = targeted && !showAllRecips ? p.emailCustomers.filter((c) => audienceEmails!.includes(c.email)) : p.emailCustomers;
  const shownEmails = recipientCustomers.map((c) => c.email);
  // parse-only: membership in a typed list of ids, keys or enum values
  const allShownSelected = shownEmails.length > 0 && shownEmails.every((e) => effEmails.includes(e));
  const emailCount = effEmails.length + (p.recipientEmail.trim() ? 1 : 0);
  const toggleEmailLocal = (email: string) => setEmailSel(() => {
    const base = emailSel ?? defaultEmails;
    // parse-only: membership in a typed list of ids, keys or enum values
    return base.includes(email) ? base.filter((e) => e !== email) : [...base, email];
  });

  // ── SMS recipients (global selection, existing behavior) ──
  // parse-only: membership in a typed list of ids, keys or enum values
  const allPhonesOn = p.phoneCustomers.length > 0 && p.phoneCustomers.every((c) => p.selectedPhones.includes(c.phone));
  const phoneCount = p.selectedPhones.length + (p.recipientPhone.trim() ? 1 : 0);
  // parse-only: membership in a typed list of ids, keys or enum values
  const togglePhone = (phone: string) => p.setSelectedPhones(p.selectedPhones.includes(phone) ? p.selectedPhones.filter((e) => e !== phone) : [...p.selectedPhones, phone]);

  const emailBody = isWriting ? (
    <div className="flex items-center gap-2 rounded-lg bg-secondary/50 p-3 text-sm text-muted-foreground">
      <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" />
      <span>✍️ Writing your {style.label.toLowerCase()}… it'll appear here in a few seconds.</span>
    </div>
  ) : (
    <div className="rounded-xl border border-border overflow-hidden bg-secondary/20">
      <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-border bg-muted/30">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary text-[11px] font-bold">{monogram(bizName)}</span>
        <div className="min-w-0 leading-tight">
          <p className="text-xs font-medium truncate">{bizName}</p>
          <p className="text-[11px] text-muted-foreground">{campaign.campaignType === "sms" ? "SMS · personalized" : campaign.status === "sent" ? "sent to your customers" : "to your customers · personalized"}</p>
        </div>
        {editable && !editing && (
          <button onClick={() => p.setEditingId(campaign.id)} className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors">
            <Pencil className="w-3 h-3" /> Edit
          </button>
        )}
      </div>
      {editing ? (
        <div className="p-3 space-y-1.5">
          <Textarea autoFocus value={draftValue} onChange={(e) => p.setEdits((prev) => ({ ...prev, [campaign.id]: e.target.value }))} className="min-h-[200px] resize-y bg-background text-sm leading-relaxed" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-muted-foreground">Names personalize per recipient.</span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { p.setEdits((prev) => { const n = { ...prev }; delete n[campaign.id]; return n; }); p.setEditingId(null); }}>{dirty ? "Reset" : "Done"}</Button>
              {dirty && (
                <Button size="sm" className="h-7 text-xs" disabled={p.updateCampaign.isPending || !draftValue.trim()} onClick={() => p.updateCampaign.mutate({ campaignId: campaign.id, content: draftValue }, { onSuccess: () => p.setEditingId(null) })}>
                  {p.updateCampaign.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}Save edits
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className={`px-4 py-3 ${bodyProse}`}>
          <Streamdown>{personalizePreview(draftValue)}</Streamdown>
        </div>
      )}
    </div>
  );

  // ── scheduled recipients (per-campaign) ──
  const scheduledRecipients = campaign.status === "scheduled" && (() => {
    const isEmail = campaign.campaignType === "email";
    const stored = isEmail
      ? (campaign.scheduled?.recipientEmails ?? p.emailCustomers.map((c) => c.email))
      : (campaign.scheduled?.recipientPhones ?? p.phoneCustomers.map((c) => c.phone));
    const sel = p.schedSel[campaign.id] ?? stored;
    const adhoc = p.schedAdhoc[campaign.id] ?? "";
    const effective = Array.from(new Set([...sel, ...(adhoc.trim() ? [adhoc.trim()] : [])]));
    // A set: the recipients chosen, in any order.
    const chgd = !sameValue(sel, stored, { asSet: true }) || adhoc.trim().length > 0;
    const list = isEmail ? p.emailCustomers : p.phoneCustomers;
    const val = (c: any) => (isEmail ? c.email : c.phone);
    // parse-only: membership in a typed list of ids, keys or enum values
    const allOn = list.length > 0 && list.every((c) => sel.includes(val(c)));
    // parse-only: membership in a typed list of ids, keys or enum values
    const toggle = (v: string) => p.setSchedSel((prev) => { const cur = prev[campaign.id] ?? stored; return { ...prev, [campaign.id]: cur.includes(v) ? cur.filter((e) => e !== v) : [...cur, v] }; });
    const box = isEmail ? "bg-green-500/5 border-green-500/20" : "bg-blue-500/5 border-blue-500/20";
    const accentText = isEmail ? "text-green-400" : "text-blue-400";
    return (
      <div className={`p-3 border rounded-lg space-y-2 ${box}`}>
        <div className="flex items-center justify-between">
          <Label className={`text-xs flex items-center gap-1.5 ${accentText}`}>{isEmail ? <Mail className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />} Recipients ({effective.length} selected)</Label>
          {list.length > 0 && (
            <button type="button" className="text-xs text-primary hover:underline" onClick={() => p.setSchedSel((prev) => ({ ...prev, [campaign.id]: allOn ? [] : list.map(val) }))}>{allOn ? "Clear all" : `Select all (${list.length})`}</button>
          )}
        </div>
        {list.length > 0 ? (
          <div className="max-h-36 overflow-y-auto rounded-md border border-border divide-y divide-border/50">
            {list.map((c) => (
              <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 text-sm cursor-pointer hover:bg-muted/40">
                <input type="checkbox" checked={/* parse-only: membership in a typed list of ids, keys or enum values */ sel.includes(val(c))} onChange={() => toggle(val(c))} className="accent-primary w-3.5 h-3.5" />
                <span className="flex-1 min-w-0 truncate">{c.name} <span className="text-muted-foreground">· {val(c)}</span></span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No saved customers, add them in Review Requests, or type {isEmail ? "an email" : "a number"} below.</p>
        )}
        <Input placeholder={isEmail ? "or type another email to add…" : "or type another phone (E.164)…"} type={isEmail ? "email" : "text"} value={adhoc} onChange={(e) => p.setSchedAdhoc((prev) => ({ ...prev, [campaign.id]: e.target.value }))} className="h-8 text-sm" />
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-muted-foreground">Who this scheduled {isEmail ? "email" : "SMS"} goes to.</span>
          {chgd && (
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { p.setSchedSel((prev) => { const n = { ...prev }; delete n[campaign.id]; return n; }); p.setSchedAdhoc((prev) => { const n = { ...prev }; delete n[campaign.id]; return n; }); }}>Reset</Button>
              <Button size="sm" className="h-7 text-xs" disabled={p.updateSchedRecipients.isPending || effective.length === 0} onClick={() => p.updateSchedRecipients.mutate(isEmail ? { campaignId: campaign.id, recipientEmails: effective } : { campaignId: campaign.id, recipientPhones: effective })}>
                {p.updateSchedRecipients.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}Save recipients
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  })();

  const scheduledNote = campaign.status === "scheduled" && (
    <div className="flex items-start gap-2 text-xs text-sky-400 bg-sky-500/5 border border-sky-500/20 rounded-lg p-2.5">
      <Send className="w-3.5 h-3.5 mt-0.5 shrink-0" />
      <div className="flex-1 flex flex-col gap-2">
        <span>{campaign.scheduledFor ? `Scheduled to go out ${new Date(campaign.scheduledFor).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.` : "Scheduled to go out automatically."} Edit the copy above anytime before then, your saved version is what gets sent.</span>
        {p.taskByCampaign[campaign.id] && (
          <div>
            <Button size="sm" variant="secondary" className="h-7 text-xs" disabled={p.sendScheduledNow.isPending || !(campaign.content ?? "").trim()} onClick={() => p.sendScheduledNow.mutate({ id: p.taskByCampaign[campaign.id] })}>
              {p.sendScheduledNow.isPending && p.sendScheduledNow.variables?.id === p.taskByCampaign[campaign.id] ? <><Loader2 className="w-3 h-3 mr-1 animate-spin" />Sending…</> : <><Send className="w-3 h-3 mr-1" />Send now</>}
            </Button>
          </div>
        )}
      </div>
    </div>
  );

  // ── draft recipients + approve/reject ──
  const draftActions = campaign.status === "draft" && (
    <div className="space-y-3">
      {campaign.campaignType === "sms" && (
        <div className="p-3 bg-blue-500/5 border border-blue-500/20 rounded-lg space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs text-blue-400 flex items-center gap-1.5"><Smartphone className="w-3.5 h-3.5" /> Recipients{phoneCount > 0 ? ` (${phoneCount} selected)` : ""}</Label>
            {p.phoneCustomers.length > 0 && (
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => p.setSelectedPhones(allPhonesOn ? [] : p.phoneCustomers.map((c) => c.phone))}>{allPhonesOn ? "Clear all" : `Select all (${p.phoneCustomers.length})`}</button>
            )}
          </div>
          {p.phoneCustomers.length > 0 ? (
            <div className="max-h-36 overflow-y-auto rounded-md border border-border divide-y divide-border/50">
              {p.phoneCustomers.map((c) => (
                <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 text-sm cursor-pointer hover:bg-muted/40">
                  <input type="checkbox" checked={/* parse-only: membership in a typed list of ids, keys or enum values */ p.selectedPhones.includes(c.phone)} onChange={() => togglePhone(c.phone)} className="accent-primary w-3.5 h-3.5" />
                  <span className="flex-1 min-w-0 truncate">{c.name} <span className="text-muted-foreground">· {c.phone}</span></span>
                </label>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No saved customers with a phone yet, add them in Review Requests, or type a number below.</p>
          )}
          <Input placeholder="or type another phone (E.164, e.g. +15551234567)…" value={p.recipientPhone} onChange={(e) => p.setRecipientPhone(e.target.value)} className="h-8 text-sm" />
          <p className="text-xs text-muted-foreground">Sent from {import.meta.env.VITE_TWILIO_PHONE_NUMBER || "+1 (408) 555-0157"}</p>
        </div>
      )}
      {campaign.campaignType === "email" && (
        <div className="p-3 bg-green-500/5 border border-green-500/20 rounded-lg space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs text-green-400 flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" /> Recipients{emailCount > 0 ? ` (${emailCount} selected)` : ""}</Label>
            {recipientCustomers.length > 0 && (
              <button type="button" className="text-xs text-primary hover:underline"
                onClick={/* parse-only: membership in a typed list of ids, keys or enum values */ () => setEmailSel(allShownSelected ? effEmails.filter((e) => !shownEmails.includes(e)) : Array.from(new Set([...effEmails, ...shownEmails])))}>
                {allShownSelected ? "Clear shown" : `Select all (${recipientCustomers.length})`}
              </button>
            )}
          </div>
          {targeted && (
            <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
              <Users className="w-3 h-3 text-primary" /> Audience: <span className="text-foreground font-medium">{p.segmentName ?? "this segment"}</span> · {audienceEmails!.length} reachable.
              <button type="button" className="text-primary hover:underline" onClick={() => setShowAllRecips((v) => !v)}>{showAllRecips ? "show audience only" : "add other customers"}</button>
            </p>
          )}
          {recipientCustomers.length > 0 ? (
            <div className="max-h-36 overflow-y-auto rounded-md border border-border divide-y divide-border/50">
              {recipientCustomers.map((c) => (
                <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 text-sm cursor-pointer hover:bg-muted/40">
                  <input type="checkbox" checked={/* parse-only: membership in a typed list of ids, keys or enum values */ effEmails.includes(c.email)} onChange={() => toggleEmailLocal(c.email)} className="accent-primary w-3.5 h-3.5" />
                  <span className="flex-1 min-w-0 truncate">{c.name} <span className="text-muted-foreground">· {c.email}</span></span>
                </label>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{targeted ? "No reachable customers in this audience yet." : "No saved customers yet, add them in Contacts, or type an email below."}</p>
          )}
          <Input placeholder="or type another email to add…" type="email" value={p.recipientEmail} onChange={(e) => p.setRecipientEmail(e.target.value)} className="h-8 text-sm" />
        </div>
      )}
      <div className="flex gap-2">
        <div className="relative flex-1">
          {/* Glow while the send is actually going out → "delivering" */}
          {p.approve.isPending && <GlowEffect intensity="strong" duration={2.6} className="rounded-md text-primary" />}
          <Button
            size="sm" className="relative w-full"
            onClick={() => {
              const recipients = Array.from(new Set([...effEmails, ...(p.recipientEmail.trim() ? [p.recipientEmail.trim()] : [])]));
              const phones = Array.from(new Set([...p.selectedPhones, ...(p.recipientPhone.trim() ? [p.recipientPhone.trim()] : [])]));
              p.approve.mutate({ campaignId: campaign.id, recipientPhones: phones.length ? phones : undefined, recipientEmails: recipients.length ? recipients : undefined });
            }}
            disabled={p.approve.isPending || (campaign.campaignType === "email" && emailCount === 0) || (campaign.campaignType === "sms" && phoneCount === 0)}
          >
            {p.approve.isPending ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Sending...</> : <><Send className="w-3.5 h-3.5 mr-1.5" />Approve & Send</>}
          </Button>
        </div>
        <Button size="sm" variant="outline" className="flex-1" onClick={() => p.reject.mutate({ campaignId: campaign.id })} disabled={p.reject.isPending}>
          <XCircle className="w-3.5 h-3.5 mr-1.5" /> Reject
        </Button>
      </div>
    </div>
  );

  return (
    <MorphingDialog defaultOpen={!!p.autoOpen}>
      <MorphingDialogTrigger onClick={() => (p.onOpen ? p.onOpen(campaign) : p.setEditingId(null))} className="block w-full">
        <div data-focus-id={String(campaign.id)} className="group rounded-2xl border border-border overflow-hidden bg-card hover:border-primary/50 hover:shadow-lg transition-all text-left">
          <div className={`relative px-4 pt-3.5 pb-3 bg-gradient-to-br ${style.cover} to-transparent`}>
            <div className="flex items-center gap-2 mb-2">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${style.chip}`}><Icon className="w-3.5 h-3.5" /></span>
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{style.label} · {date}</span>
              {p.segmentName && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary max-w-[40%] truncate" title={`Written for ${p.segmentName}`}><Users className="w-2.5 h-2.5 shrink-0" /><span className="truncate">{p.segmentName}</span></span>
              )}
              <span className="ml-auto flex items-center gap-1.5">
                {statusBadge}
                {editable && (
                  <button
                    onClick={(e) => { e.stopPropagation(); p.setDeleteTarget({ id: campaign.id, title: campaign.title, scheduled: campaign.status === "scheduled" }); }}
                    disabled={deleting}
                    title={campaign.status === "scheduled" ? "Delete, cancels the schedule too" : "Delete campaign"}
                    className="text-muted-foreground hover:text-destructive p-0.5 rounded transition-colors disabled:opacity-50"
                  >
                    {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  </button>
                )}
              </span>
            </div>
            {/* Lead with the PURPOSE so near-identical emails are told apart; the actual
                copy lives inside the morph. */}
            <p className="text-[15px] font-semibold leading-snug line-clamp-2">{goal ? goal.charAt(0).toUpperCase() + goal.slice(1) : subject}</p>
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-border/60">
            <span className="text-xs text-muted-foreground line-clamp-1">{isWriting ? "Writing your copy…" : goal ? `Subject: ${subject}` : `${style.label} campaign · open to read`}</span>
            <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-primary opacity-80 group-hover:opacity-100">{editable ? "Open" : "View"} <ArrowUpRight className="w-3.5 h-3.5" /></span>
          </div>
        </div>
      </MorphingDialogTrigger>

      <MorphingDialogContainer>
        <MorphingDialogContent style={{ borderRadius: 18 }} className="relative flex w-full max-w-xl max-h-[86vh] flex-col border border-border bg-card shadow-2xl">
          <MorphingDialogClose className="bg-zinc-900/60 text-white hover:bg-zinc-900/80" />
          <div className={`shrink-0 px-5 pt-5 pb-4 bg-gradient-to-br ${style.cover} to-transparent border-b border-border`}>
            <div className="flex items-center gap-2 mb-2">
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${style.chip}`}><Icon className="w-4 h-4" /></span>
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{style.label} · {date}</span>
              {p.segmentName && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary"><Users className="w-2.5 h-2.5" /> {p.segmentName}</span>
              )}
              <span className="ml-auto mr-8">{statusBadge}</span>
            </div>
            <p className="text-lg font-semibold leading-snug pr-6">{subject}</p>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
            {!isWriting && (
              <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                <Info className="w-3.5 h-3.5 mt-px shrink-0 text-primary/70" />
                <span>
                  <span className="font-medium text-foreground/85">This is a preview</span>, “{SAMPLE_NAME}” is a sample; each recipient sees their own name.
                  {campaign.status === "draft" && <> Scroll down to choose recipients, then <span className="font-medium text-foreground/85">Approve &amp; Send</span>.</>}
                </span>
              </div>
            )}
            {/* Who this is written for, change it to rewrite the copy for a different audience. */}
            {!isWriting && p.retarget && (() => {
              const retargeting = p.retarget.isPending && p.retarget.variables?.campaignId === campaign.id;
              return (
                <div className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 transition ${pulseAudience ? "border-primary ring-2 ring-primary/60 bg-primary/5 animate-pulse" : "border-border/60 bg-secondary/20"}`}>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium"><Users className="w-3.5 h-3.5 text-primary" /> Audience</span>
                  <select
                    value={campaign.segmentId ?? "all"}
                    disabled={!editable || retargeting}
                    onChange={(e) => p.retarget.mutate({ campaignId: campaign.id, segmentId: e.target.value === "all" ? null : Number(e.target.value) })}
                    className="h-7 rounded-md border border-border bg-background px-2 text-xs disabled:opacity-70"
                  >
                    <option value="all">All customers</option>
                    {(p.segments ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.emailCount != null ? ` · ${s.emailCount}` : ""}</option>)}
                  </select>
                  {retargeting ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-primary"><Loader2 className="w-3 h-3 animate-spin" /> Rewriting for them…</span>
                  ) : editable ? (
                    <span className="text-[11px] text-muted-foreground">Changing this rewrites the copy for them.</span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Who this was written for.</span>
                  )}
                </div>
              );
            })()}
            {emailBody}
            {scheduledRecipients}
            {scheduledNote}
            {draftActions}
            {campaign.status === "sent" && (
              <div className="flex items-center gap-2 text-sm text-green-400"><CheckCircle2 className="w-4 h-4" /> Sent successfully</div>
            )}
          </div>
        </MorphingDialogContent>
      </MorphingDialogContainer>
    </MorphingDialog>
  );
}
