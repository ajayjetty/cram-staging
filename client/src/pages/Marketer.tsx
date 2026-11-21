import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { trpc } from "@/lib/trpc";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";
import { useMemo, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { useFocusParam } from "@/hooks/useFocusParam";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter,
  AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Megaphone, Loader2, Zap, Mail, Smartphone, Users, ChevronDown, Sparkles } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SegmentsDialog } from "@/components/SegmentsDialog";
import { AudienceSetupWizard } from "@/components/AudienceSetupWizard";
import { CampaignCard } from "@/components/CampaignCard";
import { Reveal } from "@/components/motion/reveal";

export default function MarketerPage() {
  const { isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();
  const [campaignType, setCampaignType] = useState<"email" | "sms" | "social">("email");
  const [goal, setGoal] = useState("");
  const [segmentId, setSegmentId] = useState<string>("all"); // "all" = everyone; else a saved audience id
  const [wizardOpen, setWizardOpen] = useState(false);
  // First-time audience setup: suggest it until they build an audience or dismiss it.
  const [setupDismissed, setSetupDismissed] = useState(() => (typeof localStorage !== "undefined" && localStorage.getItem("oj_audienceSetupDismissed") === "1"));
  const dismissSetup = () => { setSetupDismissed(true); try { localStorage.setItem("oj_audienceSetupDismissed", "1"); } catch {} };
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [selectedPhones, setSelectedPhones] = useState<string[]>([]);
  const utils = trpc.useUtils();

  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  // staleTime keeps a prefetched (feed deep-link) result "fresh" so landing here does
  // NOT immediately refetch, that second fetch re-rendered the list ~2s later and
  // bounced the scroll back to the top. Mutations still invalidate to refresh.
  // While a just-scheduled email is still having its copy written in the background,
  // poll so the "Writing…" card fills itself in; stop once none are pending.
  const campaigns = trpc.marketer.getCampaigns.useQuery(undefined, {
    enabled: !!business.data,
    staleTime: 30_000,
    refetchInterval: (q) => (q.state.data?.some((c: any) => c.status === "scheduled" && !(c.content ?? "").trim()) ? 2500 : false),
  });
  const customers = trpc.retention.listContacts.useQuery(undefined, { enabled: !!business.data });
  const segmentsList = trpc.segments.list.useQuery(undefined, { enabled: !!business.data });
  useFocusParam(!campaigns.isLoading); // scroll to & flash a campaign deep-linked from the feed
  // "change audience" deep-link (?focus=<id>&audience=1) → auto-open that card + pulse its audience selector.
  const search = useSearch();
  const focusParam = new URLSearchParams(search).get("focus");
  const wantAudience = new URLSearchParams(search).get("audience") === "1";

  // Map a scheduled campaign back to its scheduler task, so we can offer "Send now"
  // right here (fires it immediately instead of waiting for the scheduled time).
  const upcoming = trpc.scheduler.listUpcoming.useQuery(undefined, { enabled: !!business.data });
  const taskByCampaign = useMemo(() => {
    const m: Record<number, number> = {};
    for (const u of (upcoming.data ?? []) as any[]) if (u.campaignId) m[u.campaignId] = u.id;
    return m;
  }, [upcoming.data]);
  const sendScheduledNow = trpc.scheduler.runNow.useMutation({
    onSuccess: () => {
      utils.marketer.getCampaigns.invalidate();
      utils.scheduler.listUpcoming.invalidate();
      utils.dashboard.getFeed.invalidate();
      toast.success("Sending now, it'll go out in a moment");
    },
    onError: (e) => toast.error(e.message),
  });
  // Only opted-in customers are eligible recipients, opted-out contacts are never sent to.
  const emailCustomers = (customers.data ?? []).filter((c) => c.email && (c as any).optInEmail) as Array<{ id: number; name: string; email: string }>;
  // parse-only: addresses selected
  const allSelected = emailCustomers.length > 0 && emailCustomers.every((c) => selectedEmails.includes(c.email));
  const recipientCount = selectedEmails.length + (recipientEmail.trim() ? 1 : 0);
  const toggleEmail = (email: string) =>
    // parse-only: addresses selected
    setSelectedEmails((prev) => (prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]));

  const phoneCustomers = (customers.data ?? []).filter((c) => c.phone && (c as any).optInSms) as Array<{ id: number; name: string; phone: string }>;
  // parse-only: numbers selected
  const allPhonesSelected = phoneCustomers.length > 0 && phoneCustomers.every((c) => selectedPhones.includes(c.phone));
  const phoneRecipientCount = selectedPhones.length + (recipientPhone.trim() ? 1 : 0);
  const togglePhone = (phone: string) =>
    // parse-only: numbers selected
    setSelectedPhones((prev) => (prev.includes(phone) ? prev.filter((p) => p !== phone) : [...prev, phone]));

  // ── At-a-glance analytics (computed from data already loaded) ──────────────
  const campaignList = campaigns.data ?? [];
  // Two filter dimensions: channel (All/Email/SMS/Social) and status (Active vs
  // Sent). Default = ALL channels, ACTIVE status (drafts/scheduled/approved, the
  // ones you still act on); already-sent campaigns sit behind the "Sent" tab.
  const [view, setView] = useState<"active" | "sent" | "rejected">("active");
  const [channel, setChannel] = useState<"all" | "email" | "sms" | "social">("all");
  const [audFilter, setAudFilter] = useState<string>("all"); // "all" | "none" | segment id, filter the list by audience
  const channelList = campaignList
    .filter((c) => channel === "all" || c.campaignType === channel)
    .filter((c) => audFilter === "all" ? true : audFilter === "none" ? !c.segmentId : String(c.segmentId) === audFilter);
  const sentCount = channelList.filter((c) => c.status === "sent").length;
  const rejectedCount = channelList.filter((c) => c.status === "rejected").length;
  // Active = the ones you still act on (drafts/approved/scheduled), NOT sent, NOT rejected.
  const activeCount = channelList.length - sentCount - rejectedCount;
  const visibleCampaigns = channelList.filter((c) =>
    view === "sent" ? c.status === "sent"
      : view === "rejected" ? c.status === "rejected"
        : c.status !== "sent" && c.status !== "rejected",
  );
  const stats = {
    total: campaignList.length,
    sent: campaignList.filter((c) => c.status === "sent").length,
    drafts: campaignList.filter((c) => c.status === "draft").length,
    email: campaignList.filter((c) => c.campaignType === "email").length,
    sms: campaignList.filter((c) => c.campaignType === "sms").length,
    social: campaignList.filter((c) => c.campaignType === "social").length,
  };
  const sentTimes = campaignList.map((c) => c.sentAt).filter(Boolean).map((d) => new Date(d as unknown as string).getTime());
  const lastSent = sentTimes.length ? new Date(Math.max(...sentTimes)) : null;
  const relTime = (d: Date) => {
    const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
    return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days}d ago`;
  };
  const selectedSegment = segmentId !== "all" ? (segmentsList.data ?? []).find((s) => String(s.id) === segmentId) : undefined;
  const reachHint = campaignType === "email"
    ? selectedSegment
      ? `Written for “${selectedSegment.name}”, reaches ${selectedSegment.emailCount} customer${selectedSegment.emailCount !== 1 ? "s" : ""}`
      : `Will reach ${emailCustomers.length} customer${emailCustomers.length !== 1 ? "s" : ""} with an email`
    : campaignType === "sms"
    ? `Will reach ${phoneCustomers.length} customer${phoneCustomers.length !== 1 ? "s" : ""} with a phone`
    : "Creates a social post draft for your channels";

  // Map segmentId → name, so a campaign card can show which audience it was written for.
  const segById = useMemo(() => {
    const m: Record<number, string> = {};
    for (const s of segmentsList.data ?? []) m[s.id] = s.name;
    return m;
  }, [segmentsList.data]);

  // When a targeted campaign's card opens, default the send list to that audience's
  // reachable recipients (the owner can still tweak the selection before sending).
  const onOpenCampaign = async (campaign: any) => {
    setEditingId(null);
    if (campaign.status !== "draft" || !campaign.segmentId) return;
    try {
      const r = await utils.segments.recipients.fetch({ segmentId: campaign.segmentId });
      if (campaign.campaignType === "email") setSelectedEmails(r.emails);
      if (campaign.campaignType === "sms") setSelectedPhones(r.phones);
    } catch { /* fall back to manual selection */ }
  };

  const generate = trpc.marketer.generateCampaign.useMutation({
    onSuccess: () => {
      utils.marketer.getCampaigns.invalidate();
      utils.dashboard.getFeed.invalidate();
      toast.success("Campaign drafted, review it below");
      setGoal("");
    },
    onError: (e) => toast.error(e.message),
  });

  const retarget = trpc.marketer.retargetCampaign.useMutation({
    onSuccess: (d) => {
      utils.marketer.getCampaigns.invalidate();
      // re-default the send list to the new audience's reachable recipients
      utils.segments.recipients.invalidate();
      toast.success(`Re-targeted to ${d.label}, copy rewritten`);
    },
    onError: (e) => toast.error(e.message),
  });

  const approve = trpc.marketer.approveCampaign.useMutation({
    onSuccess: (d) => {
      utils.marketer.getCampaigns.invalidate();
      utils.dashboard.getFeed.invalidate();
      toast.success(`Campaign approved, ${d.deliveryNote}`);
      setRecipientPhone("");
      setRecipientEmail("");
      setSelectedEmails([]);
      setSelectedPhones([]);
    },
    onError: (e) => toast.error(e.message),
  });

  const reject = trpc.marketer.rejectCampaign.useMutation({
    onSuccess: () => { utils.marketer.getCampaigns.invalidate(); toast.success("Campaign rejected"); },
    onError: (e) => toast.error(e.message),
  });
  const deleteCampaignM = trpc.marketer.deleteCampaign.useMutation({
    onSuccess: () => {
      utils.marketer.getCampaigns.invalidate();
      utils.scheduler.listUpcoming.invalidate();
      toast.success("Campaign deleted");
      setDeleteTarget(null);
    },
    onError: (e) => toast.error(e.message),
  });
  // Which campaign is pending delete confirmation (in-app dialog, not window.confirm).
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; title: string; scheduled: boolean } | null>(null);

  // Inline editing of draft copy before sending.
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [segmentsOpen, setSegmentsOpen] = useState(false); // Audiences manager dialog
  // Which draft's body is in edit mode, otherwise it shows the rendered "email".
  const [editingId, setEditingId] = useState<number | null>(null);
  const bizName = business.data?.name ?? "Your business";
  const updateCampaign = trpc.marketer.updateCampaign.useMutation({
    onSuccess: () => { utils.marketer.getCampaigns.invalidate(); toast.success("Edits saved"); },
    onError: (e) => toast.error(e.message),
  });

  // Editing WHO a scheduled campaign goes to. Per-campaign selection overrides;
  // when absent we fall back to the campaign's stored list (or all customers).
  const [schedSel, setSchedSel] = useState<Record<number, string[]>>({});
  const [schedAdhoc, setSchedAdhoc] = useState<Record<number, string>>({});
  const updateSchedRecipients = trpc.marketer.updateScheduledRecipients.useMutation({
    onSuccess: (d) => { utils.marketer.getCampaigns.invalidate(); toast.success(`Recipients updated, ${d.count} selected`); },
    onError: (e) => toast.error(e.message),
  });

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (!isAuthenticated) return <div className="min-h-screen flex items-center justify-center"><Button asChild><a href="/signin?return=%2Fmarketer">Sign In</a></Button></div>;
  if (!business.isLoading && !business.data) { navigate("/onboarding"); return null; }

  return (
    <DashboardLayout>
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-bold flex items-center gap-2"><Megaphone className="w-5 h-5 text-purple-400" /> AI Marketer</h1>
          <p className="text-sm text-muted-foreground">Generate email, SMS, and social campaigns, approve before sending</p>
        </div>
        {/* Channel status badges. `flex-wrap` + `min-w-0 truncate`: in one rigid row at
            375px the address ("Email · hi@example.com", 93px of text) was squeezed into a
            60px box and spilled straight out through its own border and off the page,
            taking the document 8px wide with it. */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-2 bg-blue-500/10 border border-blue-500/30 rounded-lg px-3 py-1.5 min-w-0">
            <Smartphone className="w-3.5 h-3.5 shrink-0 text-blue-400" />
            <span className="text-xs text-blue-400 font-medium truncate">SMS · {import.meta.env.VITE_TWILIO_PHONE_NUMBER || "+1 (408) 555-0157"}</span>
          </div>
          <div className="flex items-center gap-2 bg-green-500/10 border border-green-500/30 rounded-lg px-3 py-1.5 min-w-0">
            <Mail className="w-3.5 h-3.5 shrink-0 text-green-400" />
            <span className="text-xs text-green-400 font-medium truncate">Email · hi@example.com</span>
          </div>
        </div>
      </header>

      <div className="p-6 space-y-6">
        {/* At-a-glance analytics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-2xl font-bold leading-none">{stats.total}</p>
            <p className="text-xs text-muted-foreground mt-1.5">Campaigns</p>
            <p className="text-[11px] text-muted-foreground/70 mt-0.5">📧 {stats.email} · 💬 {stats.sms} · 📣 {stats.social}</p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-2xl font-bold leading-none text-green-400">{stats.sent}</p>
            <p className="text-xs text-muted-foreground mt-1.5">Sent</p>
            <p className="text-[11px] text-muted-foreground/70 mt-0.5">{lastSent ? `last ${relTime(lastSent)}` : "none yet"}</p>
          </div>
          <div className={`bg-card border rounded-xl p-4 ${stats.drafts > 0 ? "border-yellow-500/40" : "border-border"}`}>
            <p className={`text-2xl font-bold leading-none ${stats.drafts > 0 ? "text-yellow-400" : ""}`}>{stats.drafts}</p>
            <p className="text-xs text-muted-foreground mt-1.5">Awaiting you</p>
            <p className="text-[11px] text-muted-foreground/70 mt-0.5">{stats.drafts > 0 ? "drafts to review" : "all caught up"}</p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-2xl font-bold leading-none">{customers.data?.length ?? 0}</p>
            <p className="text-xs text-muted-foreground mt-1.5">Audience</p>
            <p className="text-[11px] text-muted-foreground/70 mt-0.5">{emailCustomers.length} email · {phoneCustomers.length} SMS</p>
          </div>
        </div>

        {/* First-time nudge: guide the owner to build their first audiences. */}
        {!setupDismissed && segmentsList.isSuccess && (segmentsList.data?.length ?? 0) === 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
            <Users className="w-5 h-5 text-primary shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">Target the right people, set up your audiences</p>
              <p className="text-xs text-muted-foreground">Group your customers (regulars, lapsed, VIPs…) so campaigns go to who they're for. Takes a minute.</p>
            </div>
            <Button size="sm" onClick={() => setWizardOpen(true)}>Set up audiences</Button>
            <button onClick={dismissSetup} className="text-xs text-muted-foreground hover:text-foreground">Dismiss</button>
          </div>
        )}

        {/* Generate form */}
        <div className="bg-card border border-border rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold">Generate New Campaign</h3>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1.5">
                  <Users className="w-3.5 h-3.5 text-primary" /> Audiences{(segmentsList.data?.length ?? 0) > 0 ? ` (${segmentsList.data!.length})` : ""}
                  <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={() => setSegmentsOpen(true)}><Users className="w-4 h-4 mr-2" /> Manage audiences</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setWizardOpen(true)}><Sparkles className="w-4 h-4 mr-2 text-primary" /> Guided setup (redo)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-4">
            <div className="space-y-2">
              <Label>Campaign Type</Label>
              <Select value={campaignType} onValueChange={(v) => setCampaignType(v as typeof campaignType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="email">📧 Email Campaign</SelectItem>
                  <SelectItem value="sms">📱 SMS Message</SelectItem>
                  <SelectItem value="social">📣 Social Media Post</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Audience</Label>
              <Select value={segmentId} onValueChange={setSegmentId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">👥 All customers</SelectItem>
                  {(segmentsList.data ?? []).map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>{s.name} · {s.emailCount}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2 space-y-2">
              <Label>Campaign Goal (optional)</Label>
              <Input placeholder="e.g. Promote our summer special, re-engage inactive patients..." value={goal} onChange={(e) => setGoal(e.target.value)} />
            </div>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <Button onClick={() => generate.mutate({ campaignType, goal, segmentId: segmentId !== "all" ? Number(segmentId) : undefined })} disabled={generate.isPending}>
              {generate.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</> : <><Zap className="w-4 h-4 mr-2" />Generate Campaign</>}
            </Button>
            <span className="text-xs text-muted-foreground">{reachHint}</span>
          </div>
        </div>

        {/* Campaign list */}
        {!campaigns.isLoading && campaignList.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {/* Channel filter (Email / SMS / Social) */}
            <div className="flex items-center gap-1">
              {([["all", "All", campaignList.length], ["email", "Email", stats.email], ["sms", "SMS", stats.sms], ["social", "Social", stats.social]] as const).map(([key, label, count]) => (
                <button
                  key={key}
                  onClick={() => setChannel(key)}
                  className={`text-xs px-2.5 py-1 rounded-md transition-colors ${channel === key ? "bg-foreground/10 text-foreground font-medium" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {label} <span className="opacity-60">({count})</span>
                </button>
              ))}
            </div>
            <div className="w-px h-5 bg-border mx-1" />
            {/* Status tabs, Active / Sent, plus Rejected only when there are any */}
            <div className="flex items-center gap-1">
              {([
                ["active", "Active", activeCount],
                ["sent", "Sent", sentCount],
                ...(rejectedCount > 0 ? [["rejected", "Rejected", rejectedCount] as const] : []),
              ] as Array<readonly ["active" | "sent" | "rejected", string, number]>).map(([key, label, count]) => (
                <button
                  key={key}
                  onClick={() => setView(key)}
                  className={`text-sm px-3 py-1.5 rounded-lg transition-colors ${view === key ? "bg-primary/15 text-primary font-medium" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"}`}
                >
                  {label} <span className="text-xs opacity-70">({count})</span>
                </button>
              ))}
            </div>
            {/* Audience filter, narrow the list to campaigns written for a given audience. */}
            {(segmentsList.data?.length ?? 0) > 0 && (
              <>
                <div className="w-px h-5 bg-border mx-1" />
                <Select value={audFilter} onValueChange={setAudFilter}>
                  <SelectTrigger className="h-8 w-auto gap-1.5 text-xs"><Users className="w-3.5 h-3.5 text-muted-foreground" /><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All audiences</SelectItem>
                    <SelectItem value="none">No audience (everyone)</SelectItem>
                    {(segmentsList.data ?? []).map((s) => (
                      <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}
          </div>
        )}
        {campaigns.isLoading ? (
          <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : visibleCampaigns.length === 0 ? (
          <div className="text-center py-12">
            <Megaphone className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
            <p className="text-muted-foreground">{campaignList.length === 0 ? "No campaigns yet. Generate your first one above." : view === "sent" ? "No sent campaigns yet." : view === "rejected" ? "No rejected campaigns." : "No active campaigns, generate one above."}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {visibleCampaigns.map((campaign, i) => (
              <Reveal key={campaign.id} index={i}>
              <CampaignCard
                campaign={campaign}
                bizName={bizName}
                segmentName={campaign.segmentId ? segById[campaign.segmentId] : undefined}
                segments={segmentsList.data ?? []}
                retarget={retarget}
                autoOpen={wantAudience && String(campaign.id) === focusParam}
                highlightAudience={wantAudience && String(campaign.id) === focusParam}
                onOpen={onOpenCampaign}
                emailCustomers={emailCustomers}
                phoneCustomers={phoneCustomers}
                selectedEmails={selectedEmails}
                setSelectedEmails={setSelectedEmails}
                recipientEmail={recipientEmail}
                setRecipientEmail={setRecipientEmail}
                selectedPhones={selectedPhones}
                setSelectedPhones={setSelectedPhones}
                recipientPhone={recipientPhone}
                setRecipientPhone={setRecipientPhone}
                schedSel={schedSel}
                setSchedSel={setSchedSel}
                schedAdhoc={schedAdhoc}
                setSchedAdhoc={setSchedAdhoc}
                edits={edits}
                setEdits={setEdits}
                editingId={editingId}
                setEditingId={setEditingId}
                taskByCampaign={taskByCampaign}
                updateCampaign={updateCampaign}
                approve={approve}
                reject={reject}
                deleteCampaignM={deleteCampaignM}
                updateSchedRecipients={updateSchedRecipients}
                sendScheduledNow={sendScheduledNow}
                setDeleteTarget={setDeleteTarget}
              />
              </Reveal>
            ))}
          </div>
        )}
      </div>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this campaign?</AlertDialogTitle>
            <AlertDialogDescription>
              "{deleteTarget?.title}" will be permanently deleted.
              {deleteTarget?.scheduled ? " This also cancels its scheduled send." : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteCampaignM.isPending}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); if (deleteTarget) deleteCampaignM.mutate({ campaignId: deleteTarget.id }); }}
              disabled={deleteCampaignM.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteCampaignM.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" />Deleting…</> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SegmentsDialog open={segmentsOpen} onOpenChange={setSegmentsOpen} />
      <AudienceSetupWizard open={wizardOpen} onOpenChange={(o) => { setWizardOpen(o); if (!o) dismissSetup(); }} />
    </DashboardLayout>
  );
}
